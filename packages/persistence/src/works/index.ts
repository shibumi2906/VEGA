import { randomUUID } from 'node:crypto';
import { canonicalJson, contentHash, validateSnapshot, type SnapshotNode } from '@vega/domain';
import type { PoolClient } from 'pg';
export interface WorkScope {
  organizationId: string;
  projectId: string;
  workId: string;
  branchId: string;
}
export class WorksRepository {
  async create(
    client: PoolClient,
    organizationId: string,
    projectId: string,
    title: string,
  ): Promise<WorkScope> {
    const workId = randomUUID(),
      branchId = randomUUID();
    await client.query(
      'INSERT INTO works(id,organization_id,project_id,title) VALUES($1,$2,$3,$4)',
      [workId, organizationId, projectId, title],
    );
    await client.query(
      "INSERT INTO work_branches(id,organization_id,project_id,work_id,name) VALUES($1,$2,$3,$4,'main')",
      [branchId, organizationId, projectId, workId],
    );
    return { organizationId, projectId, workId, branchId };
  }
  async snapshot(
    client: PoolClient,
    scope: WorkScope,
    expectedHead: string | null,
    nodes: SnapshotNode[],
    parents: string[] = expectedHead ? [expectedHead] : [],
  ) {
    validateSnapshot(nodes);
    const { organizationId, projectId, workId, branchId } = scope;
    const branch = (
      await client.query<{ head_revision_id: string | null }>(
        'SELECT head_revision_id FROM work_branches WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND id=$4 FOR UPDATE',
        [organizationId, projectId, workId, branchId],
      )
    ).rows[0];
    if (!branch || branch.head_revision_id !== expectedHead)
      throw new Error('REVISION_HEAD_CONFLICT');
    const pending = new Map(nodes.map((node) => [node.id, node]));
    if (pending.size !== nodes.length || new Set(parents).size !== parents.length)
      throw new Error('DUPLICATE_SNAPSHOT_ID');
    const ordered: SnapshotNode[] = [],
      seen = new Set<string>();
    while (pending.size) {
      let progress = false;
      for (const [id, node] of pending)
        if (node.parentId === null || seen.has(node.parentId)) {
          ordered.push(node);
          seen.add(id);
          pending.delete(id);
          progress = true;
        }
      if (!progress) throw new Error('NODE_PARENT_MISSING_OR_CYCLE');
    }
    const manifest = {
      nodes: [...nodes]
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .map((node) => ({
          id: node.id,
          parentId: node.parentId,
          kind: node.kind,
          position: node.position,
          hash: contentHash(canonicalJson(node.data)),
          textHash: node.text === undefined ? null : contentHash(node.text),
        })),
      parents,
    };
    const bytes = canonicalJson(manifest),
      id = randomUUID();
    await client.query(
      'INSERT INTO work_revisions(id,organization_id,project_id,work_id,branch_id,schema_version,manifest,canonical_bytes) VALUES($1,$2,$3,$4,$5,1,$6,$7)',
      [
        id,
        organizationId,
        projectId,
        workId,
        branchId,
        JSON.stringify(manifest),
        Buffer.from(bytes, 'utf8'),
      ],
    );
    for (const node of ordered) {
      const stable = (
        await client.query<{ kind: string }>(
          'SELECT kind FROM work_nodes WHERE id=$1 AND organization_id=$2 AND project_id=$3 AND work_id=$4',
          [node.id, organizationId, projectId, workId],
        )
      ).rows[0];
      if (!stable)
        await client.query(
          'INSERT INTO work_nodes(id,organization_id,project_id,work_id,kind) VALUES($1,$2,$3,$4,$5)',
          [node.id, organizationId, projectId, workId, node.kind],
        );
      else if (stable.kind !== node.kind) throw new Error('STABLE_NODE_KIND_MISMATCH');
      await client.query(
        'INSERT INTO node_versions(organization_id,project_id,work_id,revision_id,node_id,kind,parent_node_id,position,schema_version,data,canonical_bytes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,1,$9,$10)',
        [
          organizationId,
          projectId,
          workId,
          id,
          node.id,
          node.kind,
          node.parentId,
          node.position,
          JSON.stringify(node.data),
          Buffer.from(canonicalJson(node.data), 'utf8'),
        ],
      );
      if (node.text !== undefined)
        await client.query(
          'INSERT INTO text_versions(organization_id,project_id,work_id,revision_id,node_id,schema_version,content,canonical_bytes) VALUES($1,$2,$3,$4,$5,1,$6,$7)',
          [
            organizationId,
            projectId,
            workId,
            id,
            node.id,
            node.text,
            Buffer.from(node.text, 'utf8'),
          ],
        );
    }
    for (const [index, parent] of parents.entries())
      await client.query(
        'INSERT INTO revision_parents(organization_id,project_id,work_id,revision_id,parent_revision_id,parent_order) VALUES($1,$2,$3,$4,$5,$6)',
        [organizationId, projectId, workId, id, parent, index],
      );
    await client.query(
      'UPDATE work_branches SET head_revision_id=$4 WHERE organization_id=$1 AND project_id=$2 AND id=$3',
      [organizationId, projectId, branchId, id],
    );
    return { id, hash: contentHash(bytes), schemaVersion: 1 };
  }
}
