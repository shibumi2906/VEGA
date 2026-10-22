import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  contentHash,
  diffSnapshots,
  modelRoutes,
  resolveRoute,
  validateSnapshot,
  type ModelRoute,
  type SnapshotNode,
  type VersionRef,
} from '@vega/domain';
import type { PoolClient, WorkScope } from '@vega/persistence';
import { Works } from '../works/service.js';
import { Jobs, type Lease } from '../operations/jobs/service.js';
import { IdentityError, type Actor } from '../identity/service.js';
import { AiBudget } from './budget/service.js';
import { buildContext, localPolicy, type AiPolicy } from './context/manifest.js';
import { loadAiSources } from './context/sources.js';
import { validateScene } from './validation/scene.js';
import type { AiProvider, ProviderInput, ProviderOutput } from './provider.js';
import { validateCompleteness } from './screenplay/assembly.js';
import { Adaptations } from '../adaptations/service.js';
import { AdaptationMappings } from '../adaptations/mapping/service.js';
export interface AiRequest {
  scope: WorkScope;
  revisionId: string;
  route: ModelRoute;
  context: ReturnType<typeof buildContext>;
  nodes: SnapshotNode[];
  tasks: (ProviderInput['task'] & { nodeId: string })[];
  maxUnits: number;
  kind: 'rewrite' | 'screenplay';
  sourceRefs?: Extract<VersionRef, { kind: 'revision' }>[];
  plan?: { id: string; hash: string; expectedSceneSet: string[]; dependencies: string[][] };
  retryOf?: string;
  inheritedCheckpoints?: {
    step: number;
    checkpoint: ReturnType<typeof validateScene>;
    outputHash: string;
  }[];
}
export interface AiTask {
  job_id: string;
  project_id: string;
  reservation_id: string;
  request: AiRequest;
  result_nodes: SnapshotNode[] | null;
  decision: string;
  accepted_revision_id: string | null;
}
export class AiService {
  readonly jobs: Jobs;
  readonly budget: AiBudget;
  constructor(readonly works: Works) {
    this.jobs = new Jobs(works.projects);
    this.budget = new AiBudget(works.projects);
  }
  configure(actor: Actor, allowedRoutes: string[]) {
    if (
      !Array.isArray(allowedRoutes) ||
      allowedRoutes.some((id) => !modelRoutes.some((r) => r.id === id)) ||
      new Set(allowedRoutes).size !== allowedRoutes.length
    )
      throw new IdentityError(422, 'AI_ROUTES_INVALID');
    return this.works.projects.run(actor, async (c) => {
      await this.works.projects.identity.requireAdministrator(actor, c);
      const row = (
        await c.query(
          'INSERT INTO ai_settings(organization_id,policy) VALUES($1,$2) ON CONFLICT(organization_id) DO UPDATE SET policy=$2,version=ai_settings.version+1 RETURNING version',
          [actor.organizationId, JSON.stringify(localPolicy(allowedRoutes))],
        )
      ).rows[0];
      return { version: row.version, allowedRoutes, fake: true };
    });
  }
  async policy(c: PoolClient, actor: Actor): Promise<AiPolicy> {
    const row = (
      await c.query<{ policy: AiPolicy; version: number }>(
        'SELECT policy,version FROM ai_settings WHERE organization_id=$1',
        [actor.organizationId],
      )
    ).rows[0];
    return row ? { ...row.policy, version: row.version } : localPolicy([]);
  }
  async current(c: PoolClient, actor: Actor, request: AiRequest) {
    await this.works.authorize(c, actor, request.scope, true);
    await this.works.projects.load(c, actor, request.scope.projectId, 'ai.run');
    const head = (
      await c.query('SELECT head_revision_id FROM work_branches WHERE id=$1', [
        request.scope.branchId,
      ])
    ).rows[0];
    if (head?.head_revision_id !== request.revisionId)
      throw new IdentityError(409, 'AI_SOURCE_STALE_COMPARE_REQUIRED');
    const actual = await this.sources(
      c,
      actor,
      request.scope,
      request.revisionId,
      request.sourceRefs,
    );
    const context = buildContext(actual.sources, request.route, await this.policy(c, actor));
    if (context.hash !== request.context.hash)
      throw new IdentityError(409, 'AI_SOURCE_STALE_COMPARE_REQUIRED');
    return actual;
  }
  async sources(
    c: PoolClient,
    actor: Actor,
    scope: WorkScope,
    revisionId: string,
    refs: AiRequest['sourceRefs'] = [],
  ) {
    const actual = await loadAiSources(c, this.works, scope, revisionId);
    for (const ref of refs) {
      if (ref.kind !== 'revision' || ref.projectId !== scope.projectId)
        throw new IdentityError(422, 'AI_SOURCE_SCOPE_INVALID');
      const sourceScope = { organizationId: actor.organizationId, ...ref };
      await this.works.authorize(c, actor, sourceScope);
      const head = (
        await c.query(
          'SELECT head_revision_id FROM work_branches WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND id=$4',
          [actor.organizationId, ref.projectId, ref.workId, ref.branchId],
        )
      ).rows[0];
      if (head?.head_revision_id !== ref.revisionId)
        throw new IdentityError(409, 'AI_SOURCE_STALE_COMPARE_REQUIRED');
      const revision = await this.works.read(c, sourceScope, ref.revisionId);
      const node = revision.nodes.find((n) => n.id === ref.nodeId);
      if (!node) throw new IdentityError(422, 'AI_SOURCE_FRAGMENT_INVALID');
      const ids = new Set([node.id]);
      for (let changed = true; changed;) {
        changed = false;
        for (const n of revision.nodes)
          if (n.parentId && ids.has(n.parentId) && !ids.has(n.id)) {
            ids.add(n.id);
            changed = true;
          }
      }
      const text = canonicalJson(revision.nodes.filter((n) => ids.has(n.id)));
      actual.sources.push({
        id: ref.nodeId,
        kind: 'revision',
        version: ref.revisionId,
        hash: contentHash(text),
        text,
        dataClass: 'internal',
        state: 'active',
      });
    }
    return actual;
  }
  create(
    actor: Actor,
    scope: WorkScope,
    input: { revisionId: string; quoteId: string; nodeId: string },
  ) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.authorize(c, actor, scope, true);
      const { nodes, sources } = await loadAiSources(c, this.works, scope, input.revisionId);
      if (!nodes.some((n) => n.id === input.nodeId && n.kind !== 'root'))
        throw new IdentityError(422, 'AI_TARGET_INVALID');
      const id = randomUUID(),
        reservation = await this.budget.reserveIn(c, actor, scope.projectId, input.quoteId);
      const route = reservation.quote.route as ModelRoute;
      if (route.capability !== 'text.rewrite' || reservation.quote.chunks !== 1)
        throw new IdentityError(422, 'AI_QUOTE_CAPABILITY');
      resolveRoute(route.id, route.capability);
      const request: AiRequest = {
        scope,
        revisionId: input.revisionId,
        route,
        context: buildContext(sources, route, await this.policy(c, actor)),
        nodes,
        tasks: [{ nodeId: input.nodeId, sceneId: input.nodeId, targetWords: 40 }],
        maxUnits: reservation.quote.max_units,
        kind: 'rewrite',
      };
      await this.current(c, actor, request);
      await this.insert(c, actor, id, reservation.id, request);
      return { id, state: 'queued', fake: true, maxMicros: reservation.quote.max_micros };
    });
  }
  async insert(c: PoolClient, actor: Actor, id: string, reservationId: string, request: AiRequest) {
    const input = { items: request.tasks.map((t) => t.nodeId) };
    await c.query(
      "INSERT INTO jobs(id,organization_id,project_id,created_by,kind,input,input_hash) VALUES($1,$2,$3,$4,'ai.generate',$5,$6)",
      [
        id,
        actor.organizationId,
        request.scope.projectId,
        actor.userId,
        JSON.stringify(input),
        contentHash(canonicalJson(input)),
      ],
    );
    await c.query(
      'INSERT INTO ai_tasks(job_id,organization_id,project_id,reservation_id,request) VALUES($1,$2,$3,$4,$5)',
      [id, actor.organizationId, request.scope.projectId, reservationId, JSON.stringify(request)],
    );
  }
  async load(c: PoolClient, actor: Actor, id: string, write = false) {
    const job = await this.jobs.load(c, actor, id, write);
    if (job.kind !== 'ai.generate') throw new IdentityError(404, 'AI_TASK_NOT_FOUND');
    const task = (
      await c.query<AiTask>(
        'SELECT * FROM ai_tasks WHERE job_id=$1' + (write ? ' FOR UPDATE' : ''),
        [id],
      )
    ).rows[0]!;
    await this.works.authorize(c, actor, task.request.scope, write);
    return task;
  }
  async execute(
    actor: Actor,
    lease: Lease,
    provider: AiProvider,
    timeoutMs = 2000,
    afterCheckpoint?: (step: number) => Promise<void>,
  ) {
    try {
      return await this.run(actor, lease, provider, timeoutMs, afterCheckpoint);
    } catch (error) {
      if (
        error instanceof Error &&
        /AI_SOURCE_STALE|AI_PROVIDER_POLICY|AI_DATA_POLICY|AI_SUMMARY_STALE/.test(error.message)
      ) {
        const task = await this.works.projects.run(actor, (c) => this.load(c, actor, lease.id));
        const unresolved = await this.works.projects.run(
          actor,
          async (c) =>
            (
              await c.query(
                "SELECT id FROM provider_requests WHERE job_id=$1 AND status IN ('sent','unknown') ORDER BY step LIMIT 1",
                [lease.id],
              )
            ).rows[0],
        );
        if (unresolved) {
          await this.unknown(actor, lease, task, unresolved.id);
          return { state: 'reconciliation_required' };
        }
        await this.finish(actor, lease, task, null, error.message);
        return { state: 'failed' };
      }
      throw error;
    }
  }
  private async run(
    actor: Actor,
    lease: Lease,
    provider: AiProvider,
    timeoutMs = 2000,
    afterCheckpoint?: (step: number) => Promise<void>,
  ) {
    const task = await this.works.projects.run(actor, async (c) => {
      await this.jobs.fenced(c, actor, lease);
      const task = await this.load(c, actor, lease.id);
      await this.current(c, actor, task.request);
      return task;
    });
    if (provider.id !== task.request.route.model.provider)
      throw new IdentityError(409, 'AI_PROVIDER_POLICY_DENIED');
    const outputs: ReturnType<typeof validateScene>[] = [];
    for (const [step, target] of task.request.tasks.entries()) {
      if (
        task.request.plan?.dependencies[step]?.some((id) => !outputs.some((o) => o.sceneId === id))
      )
        throw new Error('AI_CONTINUITY_DEPENDENCY');
      const checkpoint = await this.works.projects.run(actor, async (c) => {
        await this.jobs.fenced(c, actor, lease);
        const existing = (
          await c.query('SELECT checkpoint FROM job_steps WHERE job_id=$1 AND step=$2', [
            lease.id,
            step,
          ])
        ).rows[0]?.checkpoint;
        if (existing) return existing;
        const inherited = task.request.inheritedCheckpoints?.find((p) => p.step === step);
        if (inherited) {
          validateScene(JSON.stringify(inherited.checkpoint), target);
          if (contentHash(canonicalJson(inherited.checkpoint)) !== inherited.outputHash)
            throw new Error('AI_CHECKPOINT_HASH');
          await c.query(
            'INSERT INTO job_steps(organization_id,job_id,step,input_hash,output_hash,checkpoint,fencing_token) VALUES($1,$2,$3,$4,$5,$6,$7)',
            [
              actor.organizationId,
              lease.id,
              step,
              task.request.context.hash,
              inherited.outputHash,
              JSON.stringify(inherited.checkpoint),
              lease.token,
            ],
          );
          return inherited.checkpoint;
        }
        return undefined;
      });
      if (checkpoint) {
        outputs.push(validateScene(JSON.stringify(checkpoint), target));
        continue;
      }
      let output: ReturnType<typeof validateScene> | undefined;
      for (let repair = 0; repair <= task.request.route.maxRetries; repair++) {
        await this.jobs.heartbeat(actor, lease);
        const call = await this.works.projects.run(actor, async (c) => {
          await this.jobs.fenced(c, actor, lease);
          await this.current(c, actor, task.request);
          const prior = (
            await c.query('SELECT * FROM provider_requests WHERE job_id=$1 AND step=$2', [
              lease.id,
              step * 2 + repair,
            ])
          ).rows[0];
          if (prior) return prior;
          const id = randomUUID();
          return (
            await c.query(
              "INSERT INTO provider_requests(id,organization_id,job_id,step,status) VALUES($1,$2,$3,$4,'sent') RETURNING *",
              [id, actor.organizationId, lease.id, step * 2 + repair],
            )
          ).rows[0];
        });
        let result: ProviderOutput;
        if (call.status === 'received') result = call.response;
        else if (call.status === 'sent' && call.response === null) {
          // A request row alone cannot prove a new call; use a transaction marker below.
          const fresh = await this.works.projects.run(actor, async (c) => {
            await this.jobs.fenced(c, actor, lease);
            return (
              (
                await c.query(
                  'UPDATE provider_requests SET external_id=$2 WHERE id=$1 AND external_id IS NULL RETURNING id',
                  [call.id, lease.workerId + ':' + lease.token],
                )
              ).rowCount === 1
            );
          });
          if (!fresh) {
            await this.unknown(actor, lease, task, call.id);
            return { state: 'reconciliation_required' };
          }
          const controller = new AbortController();
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            const invocation = provider.generate(
              {
                requestId: call.id,
                route: task.request.route,
                system:
                  task.request.context.system + (repair ? ' Repair the JSON schema once.' : ''),
                content: [
                  ...task.request.context.content,
                  ...outputs.map((o) => ({
                    role: 'untrusted-source' as const,
                    text: canonicalJson({
                      previousScene: o.sceneId,
                      heading: o.heading,
                      text: o.text,
                    }),
                  })),
                ],
                task: target,
                maxUnits: task.request.maxUnits,
              },
              controller.signal,
            );
            result = await Promise.race([
              invocation,
              new Promise<never>((_, reject) => {
                timer = setTimeout(() => {
                  controller.abort();
                  reject(new Error('AI_TIMEOUT'));
                }, timeoutMs);
              }),
            ]);
            if (controller.signal.aborted) throw new Error('AI_LATE_RESPONSE');
          } catch {
            await this.unknown(actor, lease, task, call.id);
            return { state: 'reconciliation_required' };
          } finally {
            if (timer) clearTimeout(timer);
          }
          if (
            result.requestId !== call.id ||
            result.modelId !== task.request.route.model.id ||
            result.modelVersion !== task.request.route.model.version ||
            result.routeId !== task.request.route.id ||
            result.routeVersion !== task.request.route.version ||
            result.promptVersion !== task.request.route.prompt.version ||
            !result.fake ||
            !Number.isSafeInteger(result.units) ||
            result.units < 0 ||
            result.units > task.request.maxUnits
          ) {
            await this.unknown(actor, lease, task, call.id);
            return { state: 'reconciliation_required' };
          }
          await this.works.projects.run(actor, async (c) => {
            await this.jobs.fenced(c, actor, lease);
            await c.query(
              "UPDATE provider_requests SET status='received',response=$2 WHERE id=$1",
              [call.id, JSON.stringify(result)],
            );
          });
        } else {
          await this.unknown(actor, lease, task, call.id);
          return { state: 'reconciliation_required' };
        }
        try {
          output = validateScene(result.json, target);
          break;
        } catch {
          /* bounded repair; bill known units even if output is invalid */
        }
      }
      if (!output) {
        await this.finish(actor, lease, task, null, 'AI_OUTPUT_INVALID');
        return { state: 'failed' };
      }
      await this.works.projects.run(actor, async (c) => {
        await this.jobs.fenced(c, actor, lease);
        await c.query(
          'INSERT INTO job_steps(organization_id,job_id,step,input_hash,output_hash,checkpoint,fencing_token) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING',
          [
            actor.organizationId,
            lease.id,
            step,
            task.request.context.hash,
            contentHash(canonicalJson(output)),
            JSON.stringify(output),
            lease.token,
          ],
        );
      });
      outputs.push(output);
      if (afterCheckpoint) await afterCheckpoint(step);
    }
    const nodes = structuredClone(task.request.nodes);
    for (const [i, output] of outputs.entries()) {
      const node = nodes.find((n) => n.id === task.request.tasks[i]!.nodeId)!;
      node.text = output.text;
      node.data = {
        ...node.data,
        ai: {
          jobId: lease.id,
          manifestHash: task.request.context.hash,
          assumptions: output.assumptions,
          fake: true,
        },
      };
    }
    if (task.request.plan) validateCompleteness(task.request.plan.expectedSceneSet, outputs, nodes);
    await this.finish(actor, lease, task, nodes);
    return { state: 'completed', fake: true };
  }
  async unknown(actor: Actor, lease: Lease, task: AiTask, callId: string) {
    return this.works.projects.run(actor, async (c) => {
      await this.jobs.fenced(c, actor, lease);
      await c.query("UPDATE provider_requests SET status='unknown' WHERE id=$1", [callId]);
      await this.budget.finishIn(c, actor, task.reservation_id, 'unknown');
      await c.query(
        "UPDATE jobs SET state='reconciliation_required',error_class='unknown_external',lease_until=NULL,version=version+1 WHERE id=$1",
        [lease.id],
      );
    });
  }
  async finish(
    actor: Actor,
    lease: Lease,
    task: AiTask,
    nodes: SnapshotNode[] | null,
    error: string | null = null,
  ) {
    return this.works.projects.run(actor, async (c) => {
      await this.jobs.fenced(c, actor, lease);
      const rows = (
        await c.query<{ response: ProviderOutput }>(
          "SELECT response FROM provider_requests WHERE job_id=$1 AND status='received'",
          [lease.id],
        )
      ).rows;
      const micros = rows.reduce(
        (sum, r) => sum + BigInt(r.response.units) * BigInt(task.request.route.price.microsPerUnit),
        0n,
      );
      await this.budget.finishIn(
        c,
        actor,
        task.reservation_id,
        'settle',
        micros.toString(),
        lease.id,
      );
      if (nodes) {
        validateSnapshot(nodes);
        await this.current(c, actor, task.request);
        await c.query('UPDATE ai_tasks SET result_nodes=$2 WHERE job_id=$1', [
          lease.id,
          JSON.stringify(nodes),
        ]);
      }
      await c.query("UPDATE jobs SET state='validating' WHERE id=$1", [lease.id]);
      await c.query(
        'UPDATE jobs SET state=$2,result=$3,error_class=$4,lease_until=NULL,version=version+1 WHERE id=$1',
        [
          lease.id,
          nodes ? 'completed' : 'failed',
          JSON.stringify({
            fake: true,
            proposal: !!nodes,
            manifestHash: task.request.context.hash,
            proposalHash: nodes ? contentHash(canonicalJson(nodes)) : null,
            complete: !!nodes,
            route: task.request.route,
            actualMicros: micros.toString(),
          }),
          error,
        ],
      );
    });
  }
  get(actor: Actor, id: string) {
    return this.works.projects.run(actor, async (c) => {
      const task = await this.load(c, actor, id);
      return { ...task, fake: true, job: await this.jobs.load(c, actor, id) };
    });
  }
  settings(actor: Actor, projectId: string) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.projects.load(c, actor, projectId, 'works.read');
      const policy = await this.policy(c, actor);
      return { policy, routes: modelRoutes, fake: true };
    });
  }
  list(actor: Actor, projectId: string) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.projects.load(c, actor, projectId, 'works.read');
      const rows = (
        await c.query(
          "SELECT t.job_id,t.decision,t.accepted_revision_id,t.request->>'kind' AS task_kind,j.state,j.result,j.error_class FROM ai_tasks t JOIN jobs j ON j.id=t.job_id WHERE t.organization_id=$1 AND t.project_id=$2 ORDER BY t.created_at DESC LIMIT 50",
          [actor.organizationId, projectId],
        )
      ).rows;
      const items = [];
      for (const row of rows) {
        try {
          await this.jobs.authorizeContent(
            c,
            actor,
            { id: row.job_id, kind: 'ai.generate', project_id: projectId },
            false,
          );
          items.push(row);
        } catch (error) {
          if (error instanceof IdentityError && error.status === 403) continue;
          throw error;
        }
      }
      return { items };
    });
  }
  compare(actor: Actor, id: string) {
    return this.works.projects.run(actor, async (c) => {
      const task = await this.load(c, actor, id),
        scope = task.request.scope;
      const head = (
        await c.query('SELECT head_revision_id FROM work_branches WHERE id=$1', [scope.branchId])
      ).rows[0];
      const current = await loadAiSources(c, this.works, scope, head.head_revision_id);
      let reason: string | null = null;
      try {
        await this.current(c, actor, task.request);
      } catch (e) {
        reason = e instanceof Error ? e.message : 'AI_SOURCE_STALE_COMPARE_REQUIRED';
      }
      return {
        id,
        fake: true,
        stale: !!reason,
        reason,
        before: task.request.nodes,
        current: current.nodes,
        proposal: task.result_nodes,
        changes: task.result_nodes ? diffSnapshots(current.nodes, task.result_nodes) : [],
        decision: task.decision,
      };
    });
  }
  decide(actor: Actor, id: string, decision: 'accepted' | 'rejected') {
    if (!['accepted', 'rejected'].includes(decision))
      throw new IdentityError(422, 'AI_DECISION_INVALID');
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        const owner = (
          await c.query<{ project_id: string }>(
            'SELECT project_id FROM ai_tasks WHERE organization_id=$1 AND job_id=$2',
            [actor.organizationId, id],
          )
        ).rows[0];
        if (!owner) throw new IdentityError(404, 'AI_TASK_NOT_FOUND');
        await this.works.projects.load(c, actor, owner.project_id, 'works.read', true);
        const task = await this.load(c, actor, id, true);
        if (task.decision === decision)
          return { id, decision, revisionId: task.accepted_revision_id };
        if (task.decision !== 'pending' || !task.result_nodes)
          throw new IdentityError(409, 'AI_PROPOSAL_TERMINAL');
        if (decision === 'rejected') {
          await c.query("UPDATE ai_tasks SET decision='rejected' WHERE job_id=$1", [id]);
          return { id, decision, revisionId: null };
        }
        const scope = task.request.scope,
          work = await this.works.lockWork(c, scope);
        if (!['working', 'editing'].includes(work.state))
          throw new IdentityError(409, 'NEW_DRAFT_REQUIRED');
        await c.query('SELECT 1 FROM work_branches WHERE id=$1 FOR UPDATE', [scope.branchId]);
        const doc = (
          await c.query(
            'SELECT id FROM working_documents WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 FOR UPDATE',
            [scope.organizationId, scope.projectId, scope.workId, scope.branchId],
          )
        ).rows[0];
        if (
          doc &&
          (await c.query('SELECT 1 FROM collaboration_state WHERE document_id=$1', [doc.id]))
            .rowCount
        )
          throw new IdentityError(409, 'AI_ACCEPT_COLLAB_BARRIER_REQUIRED');
        await this.current(c, actor, task.request);
        const revision = await this.works.repository.snapshot(
          c,
          scope,
          task.request.revisionId,
          task.result_nodes,
        );
        const profileId = task.result_nodes.find((n) => n.kind === 'root')?.data.profileId;
        if (task.request.sourceRefs && typeof profileId === 'string')
          await new AdaptationMappings(new Adaptations(this.works)).forRevision(
            actor,
            scope.projectId,
            profileId,
            scope,
            revision.id,
            task.result_nodes,
            id,
          );
        if (doc)
          await c.query('UPDATE working_documents SET nodes=$2,version=version+1 WHERE id=$1', [
            doc.id,
            JSON.stringify(task.result_nodes),
          ]);
        await c.query(
          "UPDATE ai_tasks SET decision='accepted',accepted_revision_id=$2 WHERE job_id=$1",
          [id, revision.id],
        );
        return { id, decision, revisionId: revision.id };
      },
    );
  }
}
