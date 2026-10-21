import { randomUUID } from 'node:crypto';
import { canonicalJson, contentHash, mergeSnapshots, type MergeChoice } from '@vega/domain';
import type { PoolClient, WorkScope } from '@vega/persistence';
import { IdentityError, type Actor } from '../identity/service.js';
import { Works } from './service.js';

export class BranchMerge {
  constructor(readonly works: Works) {}
  async branches(actor: Actor, scope: WorkScope) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.authorize(c, actor, scope);
      return (
        await c.query(
          'SELECT id,name,head_revision_id FROM work_branches WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 ORDER BY name,id',
          [scope.organizationId, scope.projectId, scope.workId],
        )
      ).rows;
    });
  }
  async fork(actor: Actor, scope: WorkScope, input: { name: string; revisionId: string }) {
    if (!input.name.trim() || input.name.length > 100)
      throw new IdentityError(422, 'BRANCH_NAME_INVALID');
    return this.works.projects.run(actor, async (c) => {
      await this.works.authorize(c, actor, scope, true);
      const work = await this.works.lockWork(c, scope);
      if (!['working', 'editing'].includes(work.state))
        throw new IdentityError(409, 'WORK_READ_ONLY');
      await this.works.read(c, scope, input.revisionId);
      const id = randomUUID();
      await c.query(
        'INSERT INTO work_branches(id,organization_id,project_id,work_id,name,head_revision_id) VALUES($1,$2,$3,$4,$5,$6)',
        [
          id,
          scope.organizationId,
          scope.projectId,
          scope.workId,
          input.name.trim(),
          input.revisionId,
        ],
      );
      return { id };
    });
  }
  private async prepare(
    c: PoolClient,
    actor: Actor,
    scope: WorkScope,
    sourceBranchId: string,
    choices: Record<string, MergeChoice>,
  ) {
    if (sourceBranchId === scope.branchId) throw new IdentityError(422, 'MERGE_SAME_BRANCH');
    await this.works.authorize(c, actor, scope, true);
    await this.works.authorize(c, actor, { ...scope, branchId: sourceBranchId });
    const work = await this.works.lockWork(c, scope);
    if (!['working', 'editing'].includes(work.state))
      throw new IdentityError(409, 'WORK_READ_ONLY');
    const branches = (
      await c.query<{ id: string; head_revision_id: string | null }>(
        'SELECT id,head_revision_id FROM work_branches WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',
        [[scope.branchId, sourceBranchId]],
      )
    ).rows;
    const target = branches.find((b) => b.id === scope.branchId)!.head_revision_id;
    const source = branches.find((b) => b.id === sourceBranchId)!.head_revision_id;
    if (!target || !source || target === source)
      throw new IdentityError(409, 'MERGE_HEADS_INVALID');
    // Read the scoped DAG once; breadth-first distances select the nearest shared ancestor.
    const graph = (
      await c.query<{ id: string; parents: string[] }>(
        "SELECT id,manifest->'parents' AS parents FROM work_revisions WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 LIMIT 10001",
        [scope.organizationId, scope.projectId, scope.workId],
      )
    ).rows;
    if (graph.length > 10000) throw new IdentityError(409, 'MERGE_HISTORY_LIMIT');
    const byId = new Map(graph.map((r) => [r.id, r.parents]));
    const ancestry = (head: string) => {
      const distances = new Map<string, number>([[head, 0]]),
        queue = [head];
      for (let i = 0; i < queue.length; i++)
        for (const parent of byId.get(queue[i]!) ?? []) {
          if (!distances.has(parent)) {
            distances.set(parent, distances.get(queue[i]!)! + 1);
            queue.push(parent);
          }
        }
      return distances;
    };
    const left = ancestry(target),
      right = ancestry(source);
    const common = [...left.keys()].filter((id) => right.has(id));
    // Criss-cross history has multiple best bases; require an explicit intermediate merge.
    const dominated = new Set<string>(),
      pending = common.flatMap((id) => byId.get(id) ?? []);
    for (let i = 0; i < pending.length; i++) {
      const id = pending[i]!;
      if (dominated.has(id)) continue;
      dominated.add(id);
      pending.push(...(byId.get(id) ?? []));
    }
    const best = common.filter((id) => !dominated.has(id));
    if (best.length !== 1)
      throw new IdentityError(409, best.length ? 'MERGE_BASE_AMBIGUOUS' : 'MERGE_NO_ANCESTOR');
    const base = best[0]!;
    const b = await this.works.read(c, scope, base),
      t = await this.works.read(c, scope, target),
      s = await this.works.read(c, scope, source);
    const result = mergeSnapshots(b.nodes, t.nodes, s.nodes, choices);
    const documents = (
      await c.query<{ id: string; epoch: string; version: number; nodes: unknown }>(
        'SELECT id,epoch,version,nodes FROM working_documents WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 FOR UPDATE',
        [scope.organizationId, scope.projectId, scope.workId, scope.branchId],
      )
    ).rows;
    // Merge cannot discard acknowledged edits not yet included in the target HEAD.
    const normalize = (nodes: unknown) =>
      canonicalJson((nodes as { id: string }[]).slice().sort((a, b) => a.id.localeCompare(b.id)));
    if (documents.some((d) => normalize(d.nodes) !== normalize(t.nodes)))
      throw new IdentityError(409, 'MERGE_SNAPSHOT_REQUIRED');
    const token = contentHash(
      canonicalJson({ base, target, source, choices, documents, nodes: result.nodes }),
    );
    return { ...result, base, target, source, sourceBranchId, token };
  }
  preview(
    actor: Actor,
    scope: WorkScope,
    input: { sourceBranchId: string; choices: Record<string, MergeChoice> },
  ) {
    return this.works.projects.run(actor, (c) =>
      this.prepare(c, actor, scope, input.sourceBranchId, input.choices),
    );
  }
  commit(
    actor: Actor,
    scope: WorkScope,
    input: { sourceBranchId: string; choices: Record<string, MergeChoice>; token: string },
  ) {
    return this.works.projects.run(actor, async (c) => {
      const preview = await this.prepare(c, actor, scope, input.sourceBranchId, input.choices);
      if (input.token !== preview.token) throw new IdentityError(412, 'MERGE_PREVIEW_STALE');
      if (!preview.ready) throw new IdentityError(409, 'MERGE_CONFLICTS_UNRESOLVED');
      const revision = await this.works.repository.snapshot(
        c,
        scope,
        preview.target,
        preview.nodes,
        [preview.target, preview.source],
      );
      await c.query(
        'INSERT INTO merge_provenance(organization_id,project_id,work_id,revision_id,base_revision_id,target_revision_id,source_revision_id,actor_id,choices,preview_hash) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
        [
          scope.organizationId,
          scope.projectId,
          scope.workId,
          revision.id,
          preview.base,
          preview.target,
          preview.source,
          actor.userId,
          JSON.stringify(input.choices),
          preview.token,
        ],
      );
      await c.query(
        'UPDATE working_documents SET epoch=gen_random_uuid(),version=version+1,nodes=$5 WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4',
        [
          scope.organizationId,
          scope.projectId,
          scope.workId,
          scope.branchId,
          JSON.stringify(preview.nodes),
        ],
      );
      return { ...revision, parents: [preview.target, preview.source], base: preview.base };
    });
  }
}
