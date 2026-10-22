import type { PoolClient } from '@vega/persistence';
import { randomUUID } from 'node:crypto';
import { canonicalJson, contentHash, type ModelRoute, type SnapshotNode } from '@vega/domain';
import { IdentityError, type Actor } from '../../identity/service.js';
import { AiService, type AiRequest } from '../service.js';
import { StoryPlans } from '../story-plan/service.js';
import { loadAiSources } from '../context/sources.js';
import { buildContext } from '../context/manifest.js';
export class ScreenplayGeneration {
  readonly plans: StoryPlans;
  constructor(readonly ai: AiService) {
    this.plans = new StoryPlans(ai);
  }
  start(actor: Actor, projectId: string, planId: string, quoteId: string) {
    return this.ai.works.projects.run(actor, (c) =>
      this.startIn(c, actor, projectId, planId, quoteId),
    );
  }
  async startIn(c: PoolClient, actor: Actor, projectId: string, planId: string, quoteId: string) {
    const project = await this.ai.works.projects.load(c, actor, projectId, 'works.write', true);
    if (project.status !== 'active') throw new IdentityError(409, 'PROJECT_NOT_ACTIVE');
    const plan = await this.plans.load(c, actor, projectId, planId);
    if (plan.document.strictMode && !plan.confirmed_at)
      throw new IdentityError(409, 'AI_STRICT_PLAN_CONFIRM_REQUIRED');
    const seed = (
      await c.query(
        'SELECT id,data FROM project_seeds WHERE organization_id=$1 AND project_id=$2 ORDER BY version DESC LIMIT 1',
        [actor.organizationId, projectId],
      )
    ).rows[0];
    if (
      seed?.id !== plan.seed_id ||
      contentHash(canonicalJson(seed.data)) !== plan.document.seed.hash
    )
      throw new IdentityError(409, 'AI_PLAN_SOURCE_STALE');
    const reservation = await this.ai.budget.reserveIn(c, actor, projectId, quoteId),
      route = reservation.quote.route as ModelRoute;
    if (
      route.capability !== 'screenplay.scene' ||
      reservation.quote.chunks !== plan.document.chunks.length ||
      plan.document.chunks.some((chunk) => reservation.quote.max_units < chunk.targetWords * 2)
    )
      throw new IdentityError(422, 'AI_BATCH_QUOTE_INVALID');
    const scope = await this.ai.works.repository.create(
        c,
        actor.organizationId,
        projectId,
        'Сценарий по плану · Fake',
      ),
      root = randomUUID();
    const nodes: SnapshotNode[] = [
      {
        id: root,
        parentId: null,
        kind: 'root',
        position: 0,
        data: { planId, planHash: plan.canonical_hash, fake: true },
      },
    ];
    const occupied = new Set(
      (
        await c.query<{ id: string }>('SELECT id FROM work_nodes WHERE id=ANY($1::uuid[])', [
          plan.document.expectedSceneSet,
        ])
      ).rows.map((n) => n.id),
    );
    const sceneIds = new Map(
      plan.document.chunks.map((chunk) => [
        chunk.sceneId,
        occupied.has(chunk.sceneId) ? randomUUID() : chunk.sceneId,
      ]),
    );
    const tasks = plan.document.chunks.map((chunk, i) => {
      const nodeId = randomUUID();
      nodes.push({
        id: sceneIds.get(chunk.sceneId)!,
        parentId: root,
        kind: 'scene',
        position: i,
        data: { type: 'scene_heading', sceneNumber: String(i + 1), planSceneId: chunk.sceneId },
        text: chunk.heading,
      });
      nodes.push({
        id: nodeId,
        parentId: sceneIds.get(chunk.sceneId)!,
        kind: 'shot',
        position: 0,
        data: { type: 'action' },
        text: '',
      });
      return {
        nodeId,
        sceneId: chunk.sceneId,
        heading: chunk.heading,
        targetWords: chunk.targetWords,
      };
    });
    const revision = await this.ai.works.repository.snapshot(c, scope, null, nodes),
      sources = await loadAiSources(c, this.ai.works, scope, revision.id);
    const request: AiRequest = {
      scope,
      revisionId: revision.id,
      route,
      context: buildContext(sources.sources, route, await this.ai.policy(c, actor)),
      nodes,
      tasks,
      maxUnits: reservation.quote.max_units,
      kind: 'screenplay',
      plan: {
        id: planId,
        hash: plan.canonical_hash,
        expectedSceneSet: plan.document.expectedSceneSet,
        dependencies: plan.document.chunks.map((c) => c.dependsOn),
      },
    };
    const id = randomUUID();
    await this.ai.insert(c, actor, id, reservation.id, request);
    return {
      id,
      state: 'queued',
      scope,
      revisionId: revision.id,
      expectedScenes: tasks.length,
      maxMicros: reservation.quote.max_micros,
      fake: true,
    };
  }
  retry(actor: Actor, id: string, quoteId: string) {
    return this.ai.works.projects.run(actor, async (c) => {
      const task = await this.ai.load(c, actor, id, true),
        job = await this.ai.jobs.load(c, actor, id);
      if (
        task.request.kind !== 'screenplay' ||
        job.state !== 'failed' ||
        job.error_class !== 'AI_OUTPUT_INVALID'
      )
        throw new IdentityError(409, 'AI_CHUNK_RETRY_NOT_ALLOWED');
      await this.ai.current(c, actor, task.request);
      const checkpoints = (
        await c.query('SELECT * FROM job_steps WHERE job_id=$1 ORDER BY step', [id])
      ).rows;
      const remaining = task.request.tasks.length - checkpoints.length;
      const reservation = await this.ai.budget.reserveIn(c, actor, task.project_id, quoteId);
      if (
        reservation.quote.chunks !== remaining ||
        canonicalJson(reservation.quote.route) !== canonicalJson(task.request.route) ||
        reservation.quote.max_units !== task.request.maxUnits
      )
        throw new IdentityError(422, 'AI_BATCH_QUOTE_INVALID');
      const nextId = randomUUID();
      const request = {
        ...task.request,
        retryOf: id,
        inheritedCheckpoints: checkpoints.map((row) => ({
          step: row.step,
          checkpoint: row.checkpoint,
          outputHash: row.output_hash,
        })),
      };
      await this.ai.insert(c, actor, nextId, reservation.id, request);
      return {
        id: nextId,
        retryOf: id,
        preservedScenes: checkpoints.length,
        remainingScenes: remaining,
        maxMicros: reservation.quote.max_micros,
        fake: true,
      };
    });
  }
  async retryQuote(actor: Actor, id: string) {
    const details = await this.ai.works.projects.run(actor, async (c) => {
      const task = await this.ai.load(c, actor, id),
        job = await this.ai.jobs.load(c, actor, id);
      if (
        task.request.kind !== 'screenplay' ||
        job.state !== 'failed' ||
        job.error_class !== 'AI_OUTPUT_INVALID'
      )
        throw new IdentityError(409, 'AI_CHUNK_RETRY_NOT_ALLOWED');
      const count = Number(
        (await c.query('SELECT count(*) AS n FROM job_steps WHERE job_id=$1', [id])).rows[0].n,
      );
      return { task, remaining: task.request.tasks.length - count };
    });
    return this.ai.budget.quote(
      actor,
      details.task.project_id,
      details.task.request.route.id,
      'screenplay.scene',
      details.task.request.maxUnits,
      details.remaining,
    );
  }
}
