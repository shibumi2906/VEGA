import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  contentHash,
  analyzeNarrative,
  type NarrativeGraph,
  type ModelRoute,
} from '@vega/domain';
import { Narratives } from '../../narrative/service.js';
import { AiService } from '../service.js';
import { buildContext } from '../context/manifest.js';
import { IdentityError, type Actor } from '../../identity/service.js';
export class NarrativeProposals {
  constructor(
    readonly narratives: Narratives,
    readonly ai: AiService,
  ) {}
  create(
    actor: Actor,
    projectId: string,
    input: { sourceId: string; nodeId: string; brief: string; quoteId: string },
  ) {
    return this.narratives.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.narratives.projects.loadActive(c, actor, projectId, 'works.write', true);
        await this.narratives.projects.load(c, actor, projectId, 'ai.run');
        if (typeof input.brief !== 'string' || !input.brief.trim() || input.brief.length > 1000)
          throw new IdentityError(422, 'NARRATIVE_BRIEF_REQUIRED');
        const source = await this.narratives.get(actor, projectId, input.sourceId);
        if (!source.document.nodes.some((n) => n.id === input.nodeId && !n.ending))
          throw new IdentityError(422, 'NARRATIVE_BRANCH_NODE_INVALID');
        const existing = (
          await c.query(
            'SELECT * FROM narrative_proposals WHERE organization_id=$1 AND project_id=$2 AND quote_id=$3',
            [actor.organizationId, projectId, input.quoteId],
          )
        ).rows[0];
        if (existing) {
          if (
            existing.source_id !== source.id ||
            existing.request.nodeId !== input.nodeId ||
            existing.request.brief !== input.brief
          )
            throw new IdentityError(409, 'NARRATIVE_QUOTE_REUSED');
          return { id: existing.id, fake: true, reused: true };
        }
        const reservation = await this.ai.budget.reserveIn(c, actor, projectId, input.quoteId),
          route = reservation.quote.route as ModelRoute;
        if (route.capability !== 'narrative.branch' || reservation.quote.chunks !== 1)
          throw new IdentityError(422, 'NARRATIVE_QUOTE_INVALID');
        const context = buildContext(
          [
            {
              id: source.id,
              kind: 'plan',
              version: source.id,
              hash: source.canonical_hash,
              text: canonicalJson(source.document),
              dataClass: 'internal',
              state: 'active',
            },
          ],
          route,
          await this.ai.policy(c, actor),
        );
        const result = structuredClone(source.document),
          seed = contentHash(source.canonical_hash + input.nodeId + input.brief);
        const stableId = (suffix: string) => {
          const hash = contentHash(seed + suffix).slice(0, 32);
          return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20)}`;
        };
        const nodeId = stableId('node');
        result.nodes.push({
          id: nodeId,
          title: 'Fake proposed ending',
          text: 'Local deterministic Fake: ' + input.brief,
          ending: true,
          x: 20 + (result.nodes.length % 3) * 260,
          y: 20 + Math.floor(result.nodes.length / 3) * 120,
        });
        result.edges.push({
          id: stableId('edge'),
          from: input.nodeId,
          to: nodeId,
          label: 'Fake proposed branch',
          condition: { kind: 'literal', value: true },
          effects: [],
        });
        const analysis = analyzeNarrative(result);
        if (analysis.analysis_incomplete || analysis.issues.some((i) => i.severity === 'error'))
          throw new IdentityError(422, 'NARRATIVE_PROPOSAL_INVALID');
        const id = randomUUID();
        await c.query(
          'INSERT INTO narrative_proposals(id,organization_id,project_id,source_id,source_hash,quote_id,reservation_id,request,result,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
          [
            id,
            actor.organizationId,
            projectId,
            source.id,
            source.canonical_hash,
            input.quoteId,
            reservation.id,
            JSON.stringify({
              nodeId: input.nodeId,
              brief: input.brief,
              route,
              contextHash: context.hash,
              manifest: context.manifest,
              fake: true,
            }),
            JSON.stringify(result),
            actor.userId,
          ],
        );
        await this.ai.budget.finishIn(c, actor, reservation.id, 'settle', '0', id);
        return { id, fake: true, reused: false };
      },
    );
  }
  get(actor: Actor, projectId: string, id: string) {
    return this.narratives.projects.run(actor, async (c) => {
      await this.narratives.projects.load(c, actor, projectId, 'works.read');
      const row = (
        await c.query<{
          id: string;
          source_id: string;
          source_hash: string;
          result: NarrativeGraph;
          decision: string;
          accepted_id: string | null;
          request: unknown;
        }>(
          'SELECT * FROM narrative_proposals WHERE organization_id=$1 AND project_id=$2 AND id=$3',
          [actor.organizationId, projectId, id],
        )
      ).rows[0];
      if (!row) throw new IdentityError(404, 'NARRATIVE_PROPOSAL_NOT_FOUND');
      await this.narratives.get(actor, projectId, row.source_id);
      return row;
    });
  }
  accept(actor: Actor, projectId: string, id: string, expectedVersion: number) {
    return this.narratives.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.narratives.projects.loadActive(c, actor, projectId, 'works.write', true);
        const proposal = await this.get(actor, projectId, id);
        if (proposal.decision !== 'pending')
          throw new IdentityError(409, 'NARRATIVE_PROPOSAL_DECIDED');
        const source = await this.narratives.get(actor, projectId, proposal.source_id);
        if (source.canonical_hash !== proposal.source_hash || source.version !== expectedVersion)
          throw new IdentityError(412, 'NARRATIVE_PROPOSAL_STALE');
        const saved = await this.narratives.save(actor, projectId, {
          document: proposal.result,
          documentId: source.document_id,
          expectedVersion,
        });
        await c.query(
          "UPDATE narrative_proposals SET decision='accepted',accepted_id=$2 WHERE id=$1",
          [id, saved.id],
        );
        return { ...saved, approved: false };
      },
    );
  }
  reject(actor: Actor, projectId: string, id: string) {
    return this.narratives.projects.run(actor, async (c) => {
      await this.narratives.projects.loadActive(c, actor, projectId, 'works.write', true);
      const p = await this.get(actor, projectId, id);
      if (p.decision !== 'pending') throw new IdentityError(409, 'NARRATIVE_PROPOSAL_DECIDED');
      await c.query("UPDATE narrative_proposals SET decision='rejected' WHERE id=$1", [id]);
      return { id, decision: 'rejected' };
    });
  }
}
