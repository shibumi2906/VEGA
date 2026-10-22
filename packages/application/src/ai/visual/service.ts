import { randomUUID } from 'node:crypto';
import { canonicalJson, contentHash, type ImageEditSpec, type ModelRoute } from '@vega/domain';
import type { PoolClient } from '@vega/persistence';
import { AiService } from '../service.js';
import { buildContext } from '../context/manifest.js';
import type { Lease } from '../../operations/jobs/service.js';
import { VisualBibles } from '../../visual/bible.js';
import { ImageEdits } from '../../visual/edits.js';
import { IdentityError, type Actor } from '../../identity/service.js';
interface VisualInput {
  key: string;
  sourceVersionId: string;
  bibleVersionId: string;
  maskEditId: string | null;
  quoteId: string;
  seed: number;
}
interface Request {
  input: VisualInput;
  spec: ImageEditSpec;
  route: ModelRoute;
  context: ReturnType<typeof buildContext>;
}
interface Proposal {
  job_id: string;
  project_id: string;
  request: Request;
  reservation_id: string;
  result_version_id: string | null;
  decision: string;
  review: unknown;
  edit_id: string | null;
}
export class VisualGeneration {
  readonly edits: ImageEdits;
  constructor(
    readonly ai: AiService,
    readonly bibles: VisualBibles,
  ) {
    this.edits = new ImageEdits(bibles.rights);
  }
  async context(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    input: VisualInput,
    route: ModelRoute,
  ) {
    const bible = await this.bibles.load(c, actor, projectId, input.bibleVersionId);
    if (!bible.approved) throw new IdentityError(409, 'VISUAL_APPROVED_REFS_REQUIRED');
    if (
      !bible.document.boards.some((b) =>
        b.refs.some((r) => r.assetVersionId === input.sourceVersionId),
      )
    )
      throw new IdentityError(409, 'VISUAL_SOURCE_APPROVED_REF_REQUIRED');
    if ((await this.bibles.blockers(c, actor, projectId, bible.document, true)).length)
      throw new IdentityError(409, 'VISUAL_AI_RIGHTS_BLOCKED');
    const source = await this.edits.source(c, actor, projectId, input.sourceVersionId);
    let spec: ImageEditSpec = { schemaVersion: 1, ppi: 300, operations: [] };
    if (input.maskEditId) {
      const edit = await this.edits.get(actor, projectId, input.maskEditId);
      if (edit.sourceVersionId !== input.sourceVersionId)
        throw new IdentityError(422, 'VISUAL_MASK_SOURCE_INVALID');
      spec = edit.spec;
    }
    const context = buildContext(
      [
        {
          id: bible.id,
          kind: 'plan',
          version: bible.id,
          hash: bible.canonical_hash,
          text: canonicalJson(bible.document),
          dataClass: 'internal',
          state: 'active',
        },
        {
          id: input.sourceVersionId,
          kind: 'revision',
          version: input.sourceVersionId,
          hash: source.hash,
          text: canonicalJson({
            sourceHash: source.hash,
            maskEditId: input.maskEditId,
            spec,
            seed: input.seed,
          }),
          dataClass: 'internal',
          state: 'active',
        },
      ],
      route,
      await this.ai.policy(c, actor),
    );
    return { context, spec };
  }
  create(actor: Actor, projectId: string, input: VisualInput) {
    if (!Number.isSafeInteger(input.seed) || input.seed < 0 || input.seed > 2147483647)
      throw new IdentityError(422, 'VISUAL_SEED_INVALID');
    return this.ai.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.ai.works.projects.loadActive(c, actor, projectId, 'works.write', true);
        await this.ai.works.projects.load(c, actor, projectId, 'ai.run');
        await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,99))', [input.key]);
        const hash = contentHash(canonicalJson(input));
        const prior = (
          await c.query(
            'SELECT job_id,request_hash FROM visual_proposals WHERE organization_id=$1 AND project_id=$2 AND request_key=$3',
            [actor.organizationId, projectId, input.key],
          )
        ).rows[0];
        if (prior) {
          if (prior.request_hash !== hash) throw new IdentityError(409, 'VISUAL_KEY_REUSED');
          return { id: prior.job_id, fake: true };
        }
        const reservation = await this.ai.budget.reserveIn(c, actor, projectId, input.quoteId),
          route = reservation.quote.route as ModelRoute;
        if (route.capability !== 'image.variant' || reservation.quote.chunks !== 1)
          throw new IdentityError(422, 'VISUAL_QUOTE_INVALID');
        const { context, spec } = await this.context(c, actor, projectId, input, route),
          request: Request = { input, context, spec, route },
          id = randomUUID();
        await c.query(
          "INSERT INTO jobs(id,organization_id,project_id,created_by,kind,input,input_hash) VALUES($1,$2,$3,$4,'visual.generate',$5,$6)",
          [
            id,
            actor.organizationId,
            projectId,
            actor.userId,
            JSON.stringify({ items: [input.sourceVersionId] }),
            contentHash(canonicalJson(request)),
          ],
        );
        await c.query(
          'INSERT INTO visual_proposals(job_id,organization_id,project_id,request_key,request_hash,request,reservation_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [
            id,
            actor.organizationId,
            projectId,
            input.key,
            hash,
            JSON.stringify(request),
            reservation.id,
          ],
        );
        return { id, fake: true };
      },
    );
  }
  async load(c: PoolClient, actor: Actor, id: string, write = false) {
    const job = await this.ai.jobs.load(c, actor, id, write);
    if (job.kind !== 'visual.generate') throw new IdentityError(404, 'VISUAL_PROPOSAL_NOT_FOUND');
    return (
      await c.query<Proposal>(
        'SELECT * FROM visual_proposals WHERE organization_id=$1 AND job_id=$2' +
          (write ? ' FOR UPDATE' : ''),
        [actor.organizationId, id],
      )
    ).rows[0]!;
  }
  async execute(actor: Actor, lease: Lease) {
    return this.ai.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.ai.jobs.fenced(c, actor, lease);
        const p = await this.load(c, actor, lease.id, true),
          current = await this.context(c, actor, p.project_id, p.request.input, p.request.route);
        if (current.context.hash !== p.request.context.hash)
          throw new IdentityError(409, 'VISUAL_CONTEXT_STALE');
        const brightness = ((p.request.input.seed % 7) + 1) / 40;
        const spec = {
          ...p.request.spec,
          operations: [
            ...p.request.spec.operations,
            { type: 'color' as const, brightness, saturation: 1 },
          ],
        };
        const output = await this.edits.save(actor, p.project_id, {
          key: lease.id,
          sourceVersionId: p.request.input.sourceVersionId,
          spec,
        });
        await this.ai.jobs.fenced(c, actor, lease);
        await this.ai.budget.finishIn(c, actor, p.reservation_id, 'settle', '0', lease.id);
        await c.query(
          'UPDATE visual_proposals SET result_version_id=$2,edit_id=$3 WHERE job_id=$1',
          [lease.id, output.resultVersionId, output.id],
        );
        const result = {
          fake: true,
          provider: 'local-deterministic-fake',
          contextHash: p.request.context.hash,
          model: p.request.route.model,
          cost: { actualMicros: '0', currency: 'USD' },
          seed: p.request.input.seed,
          seedSupported: true,
          resultVersionId: output.resultVersionId,
          editId: output.id,
          identity: 'unchecked',
          space: 'unchecked',
          style: 'unchecked',
        };
        await c.query(
          'INSERT INTO job_steps(organization_id,job_id,step,input_hash,output_hash,checkpoint,fencing_token) VALUES($1,$2,0,$3,$4,$5,$6)',
          [
            actor.organizationId,
            lease.id,
            p.request.context.hash,
            output.hash,
            JSON.stringify(result),
            lease.token,
          ],
        );
        await c.query("UPDATE jobs SET state='validating' WHERE id=$1", [lease.id]);
        await c.query(
          "UPDATE jobs SET state='completed',result=$2,lease_until=NULL,version=version+1 WHERE id=$1",
          [lease.id, JSON.stringify(result)],
        );
        return result;
      },
    );
  }
  get(actor: Actor, id: string) {
    return this.ai.works.projects.run(actor, async (c) => {
      const p = await this.load(c, actor, id);
      return { ...p, fake: true, job: await this.ai.jobs.load(c, actor, id) };
    });
  }
  decide(
    actor: Actor,
    id: string,
    input: {
      decision: 'accepted' | 'rejected';
      identity: 'confirmed' | 'uncertain' | 'rejected';
      space: 'confirmed' | 'uncertain' | 'rejected';
      style: 'confirmed' | 'uncertain' | 'rejected';
      notes: string;
    },
  ) {
    if (
      !['accepted', 'rejected'].includes(input.decision) ||
      !input.notes?.trim() ||
      input.notes.length > 2000 ||
      [input.identity, input.space, input.style].some(
        (v) => !['confirmed', 'uncertain', 'rejected'].includes(v),
      )
    )
      throw new IdentityError(422, 'VISUAL_REVIEW_INVALID');
    if (
      input.decision === 'accepted' &&
      [input.identity, input.space, input.style].some((v) => v !== 'confirmed')
    )
      throw new IdentityError(409, 'VISUAL_CONTINUITY_REVIEW_REQUIRED');
    return this.ai.works.projects.run(actor, async (c) => {
      const p = await this.load(c, actor, id, true);
      await this.ai.works.projects.loadActive(c, actor, p.project_id, 'works.write', true);
      if (p.decision === input.decision && canonicalJson(p.review) === canonicalJson(input))
        return { id, decision: p.decision };
      if (p.decision !== 'pending' || !p.result_version_id)
        throw new IdentityError(409, 'VISUAL_PROPOSAL_TERMINAL');
      if (input.decision === 'accepted')
        await this.context(c, actor, p.project_id, p.request.input, p.request.route);
      await c.query('UPDATE visual_proposals SET decision=$2,review=$3 WHERE job_id=$1', [
        id,
        input.decision,
        JSON.stringify(input),
      ]);
      return { id, decision: input.decision };
    });
  }
}
