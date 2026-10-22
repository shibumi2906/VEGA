import { randomUUID } from 'node:crypto';
import {
  validateGraphShape,
  analyzeNarrative,
  canonicalJson,
  contentHash,
  type NarrativeGraph,
} from '@vega/domain';
import { Projects } from '../projects/service.js';
import { IdentityError, type Actor } from '../identity/service.js';
export class Narratives {
  constructor(readonly projects: Projects) {}
  approve(actor: Actor, projectId: string, id: string, hash: string) {
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.requireApprover(c, actor, projectId);
        const row = await this.get(actor, projectId, id);
        if (row.canonical_hash !== hash)
          throw new IdentityError(412, 'NARRATIVE_APPROVAL_HASH_STALE');
        if (
          row.analysis.analysis_incomplete ||
          row.analysis.issues.some((i) => i.severity === 'error')
        )
          throw new IdentityError(409, 'NARRATIVE_APPROVAL_BLOCKED');
        await c.query(
          'INSERT INTO narrative_approvals(organization_id,project_id,graph_revision_id,canonical_hash,created_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
          [actor.organizationId, projectId, id, hash, actor.userId],
        );
        return { id, approved: true };
      },
    );
  }
  save(
    actor: Actor,
    projectId: string,
    input: { document: NarrativeGraph; documentId?: string; expectedVersion: number },
  ) {
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.loadActive(c, actor, projectId, 'works.write', true);
        try {
          validateGraphShape(input.document);
        } catch (e) {
          throw new IdentityError(422, e instanceof Error ? e.message : 'NARRATIVE_GRAPH_INVALID');
        }
        if (
          input.document.edges.some(
            (e) =>
              !input.document.nodes.some((n) => n.id === e.from) ||
              !input.document.nodes.some((n) => n.id === e.to),
          )
        )
          throw new IdentityError(422, 'NARRATIVE_SAME_GRAPH_REQUIRED');
        if (Buffer.byteLength(JSON.stringify(input.document)) > 4000000)
          throw new IdentityError(422, 'NARRATIVE_SIZE_LIMIT');
        const documentId = input.documentId ?? randomUUID(),
          n = Number(
            (
              await c.query(
                'SELECT coalesce(max(version),0) n FROM narrative_graphs WHERE organization_id=$1 AND project_id=$2 AND document_id=$3',
                [actor.organizationId, projectId, documentId],
              )
            ).rows[0].n,
          );
        if (n !== input.expectedVersion || (input.documentId && !n))
          throw new IdentityError(412, 'NARRATIVE_VERSION_CONFLICT');
        const id = randomUUID(),
          hash = contentHash(canonicalJson(input.document));
        await c.query(
          'INSERT INTO narrative_graphs(id,organization_id,project_id,document_id,version,document,canonical_hash,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
          [
            id,
            actor.organizationId,
            projectId,
            documentId,
            n + 1,
            JSON.stringify(input.document),
            hash,
            actor.userId,
          ],
        );
        for (const node of input.document.nodes)
          await c.query(
            'INSERT INTO narrative_nodes(organization_id,project_id,graph_revision_id,node_id,document) VALUES($1,$2,$3,$4,$5)',
            [actor.organizationId, projectId, id, node.id, JSON.stringify(node)],
          );
        for (const edge of input.document.edges)
          await c.query(
            'INSERT INTO narrative_edges(organization_id,project_id,graph_revision_id,edge_id,from_node,to_node,document) VALUES($1,$2,$3,$4,$5,$6,$7)',
            [
              actor.organizationId,
              projectId,
              id,
              edge.id,
              edge.from,
              edge.to,
              JSON.stringify(edge),
            ],
          );
        return { id, documentId, version: n + 1, hash, analysis: analyzeNarrative(input.document) };
      },
    );
  }
  get(actor: Actor, projectId: string, id: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      const row = (
        await c.query<{
          id: string;
          document_id: string;
          version: number;
          document: NarrativeGraph;
          canonical_hash: string;
        }>('SELECT * FROM narrative_graphs WHERE organization_id=$1 AND project_id=$2 AND id=$3', [
          actor.organizationId,
          projectId,
          id,
        ])
      ).rows[0];
      if (!row) throw new IdentityError(404, 'NARRATIVE_NOT_FOUND');
      return { ...row, analysis: analyzeNarrative(row.document) };
    });
  }
  list(actor: Actor, projectId: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      return {
        items: (
          await c.query(
            "SELECT id,version,document->>'title' title FROM narrative_graphs WHERE organization_id=$1 AND project_id=$2 ORDER BY created_at DESC LIMIT 100",
            [actor.organizationId, projectId],
          )
        ).rows,
      };
    });
  }
}
