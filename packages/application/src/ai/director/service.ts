import { randomUUID } from 'node:crypto';
import { canonicalJson, contentHash, resolveRoute, type DirectorDocument } from '@vega/domain';
import { insertDirector, directorHead, type PoolClient, type WorkScope } from '@vega/persistence';
import { AiService } from '../service.js';
import { loadAiSources } from '../context/sources.js';
import { buildContext } from '../context/manifest.js';
import { Director } from '../../director/service.js';
import { directorDraft } from '../../director/draft.js';
import { IdentityError, type Actor } from '../../identity/service.js';
import { JobRecovery } from '../../operations/jobs/recovery.js';
import type { Lease } from '../../operations/jobs/service.js';
interface DirectorRequest {
  scope: WorkScope;
  revisionId: string;
  context: ReturnType<typeof buildContext>;
  route: ReturnType<typeof resolveRoute>;
  expectedVersion: number;
}
interface Proposal {
  job_id: string;
  request: DirectorRequest;
  result: DirectorDocument | null;
  decision: string;
  accepted_id: string | null;
}
export class DirectorGeneration {
  readonly director: Director;
  constructor(readonly ai: AiService) {
    this.director = new Director(ai.works);
  }
  async createIn(
    c: PoolClient,
    actor: Actor,
    scope: WorkScope,
    revisionId: string,
    id: string = randomUUID(),
  ) {
    await this.ai.works.authorize(c, actor, scope, true);
    await this.ai.works.projects.load(c, actor, scope.projectId, 'ai.run');
    const sources = await loadAiSources(c, this.ai.works, scope, revisionId),
      route = resolveRoute('director.plan-fake-1', 'director.plan');
    const context = buildContext(sources.sources, route, await this.ai.policy(c, actor)),
      head = await directorHead(c, scope);
    const request: DirectorRequest = {
      scope,
      revisionId,
      route,
      context,
      expectedVersion: head?.version ?? 0,
    };
    await c.query(
      "INSERT INTO jobs(id,organization_id,project_id,created_by,kind,input,input_hash) VALUES($1,$2,$3,$4,'director.generate',$5,$6)",
      [
        id,
        actor.organizationId,
        scope.projectId,
        actor.userId,
        JSON.stringify({ items: [revisionId] }),
        contentHash(canonicalJson(request)),
      ],
    );
    await c.query(
      'INSERT INTO director_proposals(job_id,organization_id,project_id,work_id,branch_id,source_revision_id,request) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [
        id,
        actor.organizationId,
        scope.projectId,
        scope.workId,
        scope.branchId,
        revisionId,
        JSON.stringify(request),
      ],
    );
    return { id, fake: true, maxMicros: '0', mode: 'local-deterministic-template-v1' };
  }
  create(actor: Actor, scope: WorkScope, revisionId: string) {
    return this.ai.works.projects.run(actor, (c) => this.createIn(c, actor, scope, revisionId));
  }
  async load(c: PoolClient, actor: Actor, id: string) {
    await this.ai.jobs.load(c, actor, id);
    const p = (
      await c.query<Proposal>(
        'SELECT * FROM director_proposals WHERE job_id=$1 AND organization_id=$2',
        [id, actor.organizationId],
      )
    ).rows[0];
    if (!p) throw new IdentityError(404, 'DIRECTOR_PROPOSAL_NOT_FOUND');
    return p;
  }
  async current(c: PoolClient, actor: Actor, r: DirectorRequest) {
    await this.ai.works.authorize(c, actor, r.scope, true);
    await this.ai.works.projects.load(c, actor, r.scope.projectId, 'ai.run');
    const head = (
      await c.query('SELECT head_revision_id FROM work_branches WHERE id=$1', [r.scope.branchId])
    ).rows[0];
    if (head?.head_revision_id !== r.revisionId)
      throw new IdentityError(412, 'DIRECTOR_SOURCE_STALE');
    const sources = await loadAiSources(c, this.ai.works, r.scope, r.revisionId),
      context = buildContext(sources.sources, r.route, await this.ai.policy(c, actor));
    if (context.hash !== r.context.hash) throw new IdentityError(412, 'DIRECTOR_CONTEXT_STALE');
  }
  async execute(actor: Actor, lease: Lease) {
    try {
      return await this.run(actor, lease);
    } catch (error) {
      if (error instanceof IdentityError && error.code !== 'STALE_JOB_LEASE')
        await new JobRecovery(this.ai.jobs)
          .fail(actor, lease, error.status === 403 ? 'permission' : 'schema')
          .catch(() => {});
      throw error;
    }
  }
  private run(actor: Actor, lease: Lease) {
    return this.ai.works.projects.run(actor, async (c) => {
      await this.ai.jobs.fenced(c, actor, lease);
      const p = await this.load(c, actor, lease.id);
      await this.current(c, actor, p.request);
      const source = await this.ai.works.read(c, p.request.scope, p.request.revisionId),
        d = directorDraft(
          { ...p.request.scope, revisionId: source.id, hash: source.hash },
          source.nodes,
        );
      d.title += ' · Fake';
      for (const scene of d.scenes) {
        const original = source.nodes.find((n) => n.id === scene.id)!;
        scene.beat = String(original.data.beat ?? 'proposed-beat');
        scene.function = String(original.data.function ?? 'proposed-setup');
        scene.arcs = Array.isArray(original.data.arcs)
          ? original.data.arcs.map(String)
          : ['proposed-arc'];
        scene.characters = Array.isArray(original.data.characters)
          ? original.data.characters.map(String)
          : [];
        scene.summary = scene.shots
          .map((s) => s.action)
          .join(' ')
          .slice(0, 10000);
        scene.timeOfDay = scene.title.includes('NIGHT') ? 'NIGHT' : 'DAY';
        scene.environment = scene.title;
        if (Array.isArray(original.data.gags))
          scene.gags = original.data.gags.map((text) => ({
            id: randomUUID(),
            text: String(text),
            character: '',
            beat: scene.beat,
          }));
        for (const shot of scene.shots) {
          shot.location = scene.environment;
          shot.beat = scene.beat;
          shot.characters = scene.characters;
          shot.camera = {
            size: 'wide',
            position: 'eye-level',
            composition: 'center',
            angle: 'front',
            movement: 'static',
            lens: '35mm',
            montage: 'cut',
          };
          shot.sound = [
            {
              id: randomUUID(),
              kind: 'fx',
              track: 'ambience',
              text: 'Proposed room tone · Fake',
              notes: 'Review required',
              assetVersionId: null,
              startMs: 0,
              durationMs: shot.durationMs,
            },
          ];
        }
      }
      await this.director.validate(c, actor, p.request.scope, d);
      await c.query('UPDATE director_proposals SET result=$2 WHERE job_id=$1', [
        lease.id,
        JSON.stringify(d),
      ]);
      await c.query(
        'INSERT INTO job_steps(organization_id,job_id,step,input_hash,output_hash,checkpoint,fencing_token) VALUES($1,$2,0,$3,$4,$5,$6)',
        [
          actor.organizationId,
          lease.id,
          contentHash(canonicalJson(p.request)),
          contentHash(canonicalJson(d)),
          JSON.stringify({ revisionId: d.revisionId, fake: true }),
          lease.token,
        ],
      );
      await c.query("UPDATE jobs SET state='validating' WHERE id=$1", [lease.id]);
      await c.query(
        "UPDATE jobs SET state='completed',result=$2,lease_until=NULL,version=version+1 WHERE id=$1",
        [
          lease.id,
          JSON.stringify({
            fake: true,
            actualMicros: '0',
            proposal: true,
            revisionId: d.revisionId,
          }),
        ],
      );
      return d;
    });
  }
  compare(actor: Actor, id: string) {
    return this.ai.works.projects.run(actor, async (c) => {
      const p = await this.load(c, actor, id);
      let stale = false,
        reason: string | null = null;
      try {
        await this.current(c, actor, p.request);
      } catch (e) {
        if (!(e instanceof IdentityError)) throw e;
        stale = true;
        reason = e.code;
      }
      return { ...p, stale, reason, fake: true };
    });
  }
  decide(actor: Actor, id: string, decision: 'accepted' | 'rejected') {
    return this.ai.works.projects.run(actor, async (c) => {
      const hint = await this.load(c, actor, id);
      await this.ai.works.projects.load(
        c,
        actor,
        hint.request.scope.projectId,
        'works.write',
        true,
      );
      await this.ai.jobs.load(c, actor, id, true);
      const p = await this.load(c, actor, id);
      await this.ai.works.authorize(c, actor, p.request.scope, true);
      if (p.decision === decision) return { id: p.accepted_id, decision };
      if (p.decision !== 'pending') throw new IdentityError(409, 'DIRECTOR_DECISION_FINAL');
      if (!p.result) throw new IdentityError(409, 'DIRECTOR_RESULT_NOT_READY');
      let accepted: string | null = null;
      if (decision === 'accepted') {
        await this.current(c, actor, p.request);
        const head = await directorHead(c, p.request.scope);
        if ((head?.version ?? 0) !== p.request.expectedVersion)
          throw new IdentityError(412, 'DIRECTOR_VERSION_CONFLICT');
        await this.director.validate(c, actor, p.request.scope, p.result);
        await insertDirector(c, p.result);
        accepted = p.result.revisionId;
        const s = p.request.scope;
        await c.query(
          "INSERT INTO director_heads(organization_id,project_id,work_id,branch_id,document_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(organization_id,project_id,work_id,branch_id) DO UPDATE SET document_id=$5,version=director_heads.version+1,state='working'",
          [actor.organizationId, s.projectId, s.workId, s.branchId, accepted],
        );
      }
      await c.query('UPDATE director_proposals SET decision=$2,accepted_id=$3 WHERE job_id=$1', [
        id,
        decision,
        accepted,
      ]);
      return { id: accepted, decision };
    });
  }
}
