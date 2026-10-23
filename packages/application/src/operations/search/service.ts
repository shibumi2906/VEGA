import { canonicalJson, contentHash } from '@vega/domain';
import type { PoolClient } from '@vega/persistence';
import { Works } from '../../works/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
import { LocalLsa, semanticScore, type SemanticProvider } from './semantic.js';
export interface SearchFilter {
  projectId?: string;
  kind?: string;
  locale?: string;
  state?: string;
  authorId?: string;
  after?: string;
  before?: string;
  offset?: number;
  limit?: number;
  mode?: 'text' | 'semantic';
}
interface Row {
  project_id: string;
  work_id: string;
  branch_id: string;
  revision_id: string;
  node_id: string;
  source_hash: string;
  content: string;
  kind: string;
  locale: string;
  state: string;
  author_id: string | null;
  source_created_at: Date;
}
export class Search {
  constructor(
    readonly works: Works,
    readonly semantic: SemanticProvider = new LocalLsa(),
  ) {}
  async rebuildIn(c: PoolClient, actor: Actor, projectId: string) {
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,136))', [
      actor.organizationId + projectId,
    ]);
    await c.query('DELETE FROM search_documents WHERE organization_id=$1 AND project_id=$2', [
      actor.organizationId,
      projectId,
    ]);
    await c.query(
      `INSERT INTO search_documents(organization_id,project_id,work_id,branch_id,revision_id,node_id,source_hash,content,normalized,fts,kind,locale,state,author_id,source_created_at)
      SELECT t.organization_id,t.project_id,t.work_id,b.id,t.revision_id,t.node_id,r.canonical_hash,t.content,lower(normalize(t.content,NFKC)),to_tsvector('simple',t.content),n.kind,coalesce(n.data->>'locale','und'),w.state,
      (SELECT e.actor_id FROM outbox_events e WHERE e.organization_id=t.organization_id AND e.aggregate_id=t.revision_id AND e.type='works.revision.created' ORDER BY e.occurred_at LIMIT 1),r.created_at
      FROM text_versions t JOIN work_revisions r ON r.organization_id=t.organization_id AND r.id=t.revision_id
      JOIN work_branches b ON b.organization_id=t.organization_id AND b.head_revision_id=t.revision_id
      JOIN works w ON w.organization_id=t.organization_id AND w.id=t.work_id
      JOIN node_versions n ON n.organization_id=t.organization_id AND n.revision_id=t.revision_id AND n.node_id=t.node_id
      WHERE t.organization_id=$1 AND t.project_id=$2`,
      [actor.organizationId, projectId],
    );
    await c.query('DELETE FROM search_pending WHERE organization_id=$1 AND project_id=$2', [
      actor.organizationId,
      projectId,
    ]);
  }
  rebuild(actor: Actor, projectId: string) {
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.works.projects.loadActive(c, actor, projectId, 'works.write', true);
        await this.rebuildIn(c, actor, projectId);
        return { rebuilt: true };
      },
    );
  }
  consume(actor: Actor) {
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        const projects = (
          await c.query<{ project_id: string }>(
            'SELECT DISTINCT project_id FROM search_pending WHERE organization_id=$1',
            [actor.organizationId],
          )
        ).rows;
        for (const p of projects) await this.rebuildIn(c, actor, p.project_id);
        return { processed: true };
      },
    );
  }
  async allowed(c: PoolClient, actor: Actor, row: Row) {
    const scope = {
      organizationId: actor.organizationId,
      projectId: row.project_id,
      workId: row.work_id,
      branchId: row.branch_id,
    };
    try {
      await this.works.authorize(c, actor, scope);
      const revision = await this.works.read(c, scope, row.revision_id),
        node = revision.nodes.find((n) => n.id === row.node_id);
      const head = (
        await c.query(
          'SELECT b.head_revision_id,w.state FROM work_branches b JOIN works w ON w.organization_id=b.organization_id AND w.id=b.work_id WHERE b.organization_id=$1 AND b.id=$2 FOR SHARE OF b,w',
          [actor.organizationId, row.branch_id],
        )
      ).rows[0];
      return (
        !!node &&
        node.text === row.content &&
        revision.hash === row.source_hash &&
        head?.head_revision_id === row.revision_id &&
        head?.state === row.state
      );
    } catch (e) {
      if (e instanceof IdentityError && [403, 404].includes(e.status)) return false;
      throw e;
    }
  }
  query(actor: Actor, query: string, f: SearchFilter = {}) {
    if (
      typeof query !== 'string' ||
      !query.trim() ||
      query.length > 300 ||
      !Number.isInteger(f.offset ?? 0) ||
      (f.offset ?? 0) < 0 ||
      !Number.isInteger(f.limit ?? 20) ||
      (f.limit ?? 20) < 1 ||
      (f.limit ?? 20) > 100 ||
      [f.after, f.before].some((v) => v !== undefined && !Number.isFinite(Date.parse(v)))
    )
      throw new IdentityError(422, 'SEARCH_INPUT_INVALID');
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        const values: unknown[] = [actor.organizationId],
          clauses = ['organization_id=$1'];
        for (const [column, value, op] of [
          ['project_id', f.projectId, '='],
          ['kind', f.kind, '='],
          ['locale', f.locale, '='],
          ['state', f.state, '='],
          ['author_id', f.authorId, '='],
          ['source_created_at', f.after, '>='],
          ['source_created_at', f.before, '<='],
        ] as const)
          if (value !== undefined) {
            values.push(value);
            clauses.push(column + op + '$' + values.length);
          }
        if (f.mode !== 'semantic') {
          values.push(query);
          clauses.push(
            `(fts @@ plainto_tsquery('simple',$${values.length}) OR position(lower(normalize($${values.length},NFKC)) in normalized)>0 OR similarity(normalized,lower(normalize($${values.length},NFKC)))>0.2)`,
          );
        }
        const indexed = (
            await c.query<Row>(
              'SELECT * FROM search_documents WHERE ' +
                clauses.join(' AND ') +
                ' ORDER BY project_id,work_id,revision_id,node_id',
              values,
            )
          ).rows,
          authorized: Row[] = [];
        // Never rank, count, create a model or derive snippets before exact source ACL/freshness checks.
        for (const row of indexed) if (await this.allowed(c, actor, row)) authorized.push(row);
        let ranked = authorized.map((row) => ({ row, score: 1 })),
          modelId: string | null = null;
        if (f.mode === 'semantic' && authorized.length) {
          if (authorized.length > 500 || authorized.some((r) => r.content.length > 20000))
            throw new IdentityError(422, 'SEARCH_SEMANTIC_LIMIT');
          const model = this.semantic.fit(authorized.map((r) => r.content)),
            embedding = model.query(query);
          modelId = model.id;
          ranked = authorized
            .map((row, i) => ({ row, score: semanticScore(embedding, model.embeddings[i]!) }))
            .filter((r) => r.score > 0.05)
            .sort((a, b) => b.score - a.score || a.row.node_id.localeCompare(b.row.node_id));
          await c.query(
            'INSERT INTO search_models(organization_id,actor_id,model_hash,provider,corpus_hash,embeddings) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',
            [
              actor.organizationId,
              actor.userId,
              model.id,
              model.provider,
              contentHash(
                canonicalJson(authorized.map((r) => [r.revision_id, r.node_id, r.source_hash])),
              ),
              JSON.stringify(model.embeddings),
            ],
          );
        }
        const items = [];
        for (const { row, score } of ranked.slice(f.offset ?? 0, (f.offset ?? 0) + (f.limit ?? 20)))
          if (await this.allowed(c, actor, row))
            items.push({
              projectId: row.project_id,
              workId: row.work_id,
              branchId: row.branch_id,
              revisionId: row.revision_id,
              nodeId: row.node_id,
              sourceHash: row.source_hash,
              snippet: row.content.slice(0, 240),
              kind: row.kind,
              locale: row.locale,
              state: row.state,
              authorId: row.author_id,
              createdAt: row.source_created_at,
              score,
              fresh: true,
            });
        return {
          items,
          total: ranked.length,
          suggestions: [...new Set(items.map((r) => r.snippet.slice(0, 60)))].slice(0, 5),
          modelId,
          provider: f.mode === 'semantic' ? this.semantic.id : null,
        };
      },
    );
  }
}
