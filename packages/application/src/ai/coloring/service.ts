import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  contentHash,
  validateColoring,
  coloringPreflight,
  type ColoringDocument,
  type ModelRoute,
} from '@vega/domain';
import { Coloring } from '../../coloring/service.js';
import { VisualGeneration } from '../visual/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
import type { Lease } from '../../operations/jobs/service.js';
interface ColoringInput {
  quoteId: string;
  sourceVersionId: string;
  bibleVersionId: string;
  seed: number;
  document: ColoringDocument;
}
interface Proposal {
  job_id: string;
  project_id: string;
  reservation_id: string;
  request: { input: ColoringInput; route: ModelRoute; contextHash: string };
  result_id: string | null;
  decision: string;
  review: string | null;
}
export class ColoringGeneration {
  constructor(
    readonly coloring: Coloring,
    readonly visual: VisualGeneration,
  ) {}
  get ai() {
    return this.visual.ai;
  }
  create(actor: Actor, projectId: string, input: ColoringInput) {
    try {
      validateColoring(input.document);
    } catch {
      throw new IdentityError(422, 'COLORING_PROFILE_INVALID');
    }
    if (
      input.document.objects.length ||
      input.document.overlays.length ||
      !Number.isSafeInteger(input.seed) ||
      input.seed < 0 ||
      input.seed > 2147483647
    )
      throw new IdentityError(422, 'COLORING_GENERATION_INPUT_INVALID');
    return this.coloring.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.coloring.projects.loadActive(c, actor, projectId, 'works.write', true);
        await this.coloring.projects.load(c, actor, projectId, 'ai.run');
        const reservation = await this.ai.budget.reserveIn(c, actor, projectId, input.quoteId),
          route = reservation.quote.route as ModelRoute;
        if (route.capability !== 'coloring.lineart' || reservation.quote.chunks !== 1)
          throw new IdentityError(422, 'COLORING_QUOTE_INVALID');
        const context = await this.visual.context(
            c,
            actor,
            projectId,
            { ...input, key: randomUUID(), maskEditId: null },
            route,
          ),
          id = randomUUID();
        const request = { input, route, contextHash: context.context.hash };
        await c.query(
          "INSERT INTO jobs(id,organization_id,project_id,created_by,kind,input,input_hash) VALUES($1,$2,$3,$4,'coloring.generate',$5,$6)",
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
          'INSERT INTO coloring_proposals(job_id,organization_id,project_id,request,reservation_id) VALUES($1,$2,$3,$4,$5)',
          [id, actor.organizationId, projectId, JSON.stringify(request), reservation.id],
        );
        return { id, fake: true };
      },
    );
  }
  get(actor: Actor, id: string) {
    return this.coloring.projects.run(actor, async (c) => {
      const job = await this.ai.jobs.load(c, actor, id);
      if (job.kind !== 'coloring.generate')
        throw new IdentityError(404, 'COLORING_PROPOSAL_NOT_FOUND');
      return (
        await c.query<Proposal>(
          'SELECT * FROM coloring_proposals WHERE organization_id=$1 AND job_id=$2',
          [actor.organizationId, id],
        )
      ).rows[0]!;
    });
  }
  async execute(actor: Actor, lease: Lease) {
    return this.coloring.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        const p = await this.get(actor, lease.id),
          { input, route } = p.request;
        await this.coloring.projects.loadActive(c, actor, p.project_id, 'works.write', true);
        await this.ai.jobs.fenced(c, actor, lease);
        const current = await this.visual.context(
          c,
          actor,
          p.project_id,
          { ...input, key: lease.id, maskEditId: null },
          route,
        );
        if (current.context.hash !== p.request.contextHash)
          throw new IdentityError(409, 'COLORING_CONTEXT_STALE');
        const d = structuredClone(input.document),
          m = d.profile.marginMm + 5,
          count = d.profile.detail === 'simple' ? 1 : d.profile.detail === 'medium' ? 3 : 5;
        const size = Math.min((d.widthMm - 2 * m) / count - 5, d.heightMm - 2 * m - 10);
        for (let i = 0; i < count; i++) {
          const x = m + i * (size + 5),
            y = m + (input.seed % 3);
          d.objects.push({
            id: randomUUID(),
            path: `M ${x} ${y} L ${x + size} ${y} L ${x + size} ${y + size} L ${x} ${y + size} Z`,
            stroke: '#000000',
            fill: 'none',
            strokeMm: d.profile.minLineMm,
            colorNumber: String(i + 1),
          });
        }
        const issues = coloringPreflight(d),
          result = await this.coloring.save(actor, p.project_id, {
            document: d,
            expectedVersion: 0,
          });
        await this.ai.jobs.fenced(c, actor, lease);
        await this.ai.budget.finishIn(c, actor, p.reservation_id, 'settle', '0', lease.id);
        await c.query('UPDATE coloring_proposals SET result_id=$2 WHERE job_id=$1', [
          lease.id,
          result.id,
        ]);
        const output = {
          fake: true,
          provider: 'local-deterministic-fake',
          model: route.model,
          seed: input.seed,
          costMicros: '0',
          sourceVersionId: input.sourceVersionId,
          bibleVersionId: input.bibleVersionId,
          contextHash: p.request.contextHash,
          resultId: result.id,
          issues,
        };
        await c.query("UPDATE jobs SET state='validating' WHERE id=$1", [lease.id]);
        await c.query(
          "UPDATE jobs SET state='completed',result=$2,lease_until=NULL,version=version+1 WHERE id=$1",
          [lease.id, JSON.stringify(output)],
        );
        return output;
      },
    );
  }
  decide(actor: Actor, id: string, decision: 'accepted' | 'rejected', review: string) {
    return this.coloring.projects.run(actor, async (c) => {
      const p = await this.get(actor, id);
      await this.coloring.projects.loadActive(c, actor, p.project_id, 'works.write', true);
      if (
        !p.result_id ||
        !['accepted', 'rejected'].includes(decision) ||
        !review?.trim() ||
        review.length > 2000
      )
        throw new IdentityError(422, 'COLORING_REVIEW_REQUIRED');
      const updated = await c.query(
        "UPDATE coloring_proposals SET decision=$2,review=$3 WHERE job_id=$1 AND decision='proposed'",
        [id, decision, review],
      );
      if (!updated.rowCount) throw new IdentityError(409, 'COLORING_ALREADY_REVIEWED');
      return { id, decision };
    });
  }
}
