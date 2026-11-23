import { randomUUID } from 'node:crypto';
import { WorksRepository, type PoolClient, type WorkScope, type Pool } from '@vega/persistence';
import {
  workTransition,
  type WorkState,
  diffSnapshots,
  validateSnapshot,
  type SnapshotNode,
} from '@vega/domain';
import { Projects } from '../projects/service.js';
import { IdentityError, type Actor, type IdentityService } from '../identity/service.js';
import { CreativeMemory } from '../ai/creative/memory.js';
export class Works {
  readonly projects: Projects;
  readonly repository = new WorksRepository();
  constructor(pool: Pool, identity: IdentityService) {
    this.projects = new Projects(pool, identity);
  }
  async authorize(client: PoolClient, actor: Actor, scope: WorkScope, write = false) {
    if (scope.organizationId !== actor.organizationId)
      throw new IdentityError(404, 'WORK_NOT_FOUND');
    const row = (
      await client.query<{ status: string }>(
        'SELECT p.status FROM works w JOIN projects p ON p.id=w.project_id AND p.organization_id=w.organization_id JOIN work_branches b ON b.organization_id=w.organization_id AND b.project_id=w.project_id AND b.work_id=w.id AND b.id=$4 WHERE w.organization_id=$1 AND w.project_id=$2 AND w.id=$3 FOR SHARE OF p',
        [actor.organizationId, scope.projectId, scope.workId, scope.branchId],
      )
    ).rows[0];
    if (!row) throw new IdentityError(404, 'WORK_NOT_FOUND');
    await this.projects.access.require(
      client,
      this.projects.principal(actor),
      write ? 'works.write' : 'works.read',
      scope,
    );
    if (write && row.status !== 'active') throw new IdentityError(409, 'PROJECT_NOT_ACTIVE');
  }
  async read(client: PoolClient, scope: WorkScope, id: string) {
    const revision = (
      await client.query<{ id: string; canonical_hash: string; manifest: { parents: string[] } }>(
        'SELECT id,canonical_hash,manifest FROM work_revisions WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND id=$4',
        [scope.organizationId, scope.projectId, scope.workId, id],
      )
    ).rows[0];
    if (!revision) throw new IdentityError(404, 'REVISION_NOT_FOUND');
    const nodes = (
      await client.query<SnapshotNode>(
        'SELECT n.node_id AS id,n.parent_node_id AS "parentId",n.kind,n.position,n.data,t.content AS text FROM node_versions n LEFT JOIN text_versions t USING(organization_id,project_id,work_id,revision_id,node_id) WHERE n.organization_id=$1 AND n.project_id=$2 AND n.work_id=$3 AND n.revision_id=$4 ORDER BY n.node_id',
        [scope.organizationId, scope.projectId, scope.workId, id],
      )
    ).rows.map((n) => {
      if (n.text === null) delete n.text;
      return n;
    });
    return {
      id: revision.id,
      hash: revision.canonical_hash,
      parents: revision.manifest.parents,
      nodes,
    };
  }
  async lockWork(client: PoolClient, scope: WorkScope) {
    const row = (
      await client.query<{
        state: WorkState;
        version: number;
        approved_revision_id: string | null;
        approved_hash: string | null;
      }>(
        'SELECT state,version,approved_revision_id,approved_hash FROM works WHERE organization_id=$1 AND project_id=$2 AND id=$3 FOR UPDATE',
        [scope.organizationId, scope.projectId, scope.workId],
      )
    ).rows[0];
    if (!row) throw new IdentityError(404, 'WORK_NOT_FOUND');
    return row;
  }
  async lifecycle(
    actor: Actor,
    scope: WorkScope,
    input: {
      to: WorkState;
      expectedVersion: number;
      revisionId: string;
      hash: string;
      reason: string;
    },
  ) {
    if (!input.reason?.trim() || input.reason.length > 1000)
      throw new IdentityError(422, 'REASON_REQUIRED');
    return this.projects.run(actor, async (client) => {
      // Project lock precedes work and branch locks throughout lifecycle operations.
      const project = await this.projects.load(client, actor, scope.projectId, 'works.read', true);
      if (project.status !== 'active') throw new IdentityError(409, 'PROJECT_NOT_ACTIVE');
      await this.authorize(client, actor, scope);
      const work = await this.lockWork(client, scope);
      if (work.version !== input.expectedVersion)
        throw new IdentityError(412, 'WORK_VERSION_CONFLICT');
      let transition;
      try {
        transition = workTransition(work.state, input.to);
      } catch {
        throw new IdentityError(409, 'WORK_TRANSITION_INVALID');
      }
      if (transition.approval || ['release_preparation', 'released', 'archived'].includes(input.to))
        await this.projects.requireApprover(client, actor, scope.projectId);
      else
        await this.projects.access.require(
          client,
          this.projects.principal(actor),
          'works.write',
          scope,
        );
      const branch = (
        await client.query<{ head_revision_id: string | null }>(
          'SELECT head_revision_id FROM work_branches WHERE id=$1 AND organization_id=$2 AND project_id=$3 AND work_id=$4 FOR UPDATE',
          [scope.branchId, scope.organizationId, scope.projectId, scope.workId],
        )
      ).rows[0];
      if (!branch || branch.head_revision_id !== input.revisionId)
        throw new IdentityError(412, 'REVISION_HEAD_CONFLICT');
      const source = await this.read(client, scope, input.revisionId);
      if (source.hash !== input.hash) throw new IdentityError(412, 'REVISION_HASH_CONFLICT');
      if (transition.approval) {
        // Origin is authoritative server data, not editable document metadata.
        const creative = (
          await client.query<{ id: string }>(
            'SELECT id FROM creative_requests WHERE organization_id=$1 AND project_id=$2 AND artifact_refs @> $3::jsonb LIMIT 1',
            [actor.organizationId, scope.projectId, JSON.stringify([{ workId: scope.workId }])],
          )
        ).rows[0];
        if (creative)
          await new CreativeMemory(this).assertContext(
            client,
            actor,
            scope,
            creative.id,
            source.id,
          );
      }
      if (
        ['release_preparation', 'released'].includes(input.to) &&
        (work.approved_revision_id !== source.id || work.approved_hash !== source.hash)
      )
        throw new IdentityError(409, 'EXACT_APPROVAL_REQUIRED');
      let revision = { id: source.id, hash: source.hash };
      if (transition.newDraft)
        revision = await this.repository.snapshot(client, scope, source.id, source.nodes, [
          source.id,
        ]);
      if (transition.newDraft)
        await client.query(
          'UPDATE working_documents SET epoch=gen_random_uuid(),version=version+1,nodes=$5 WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4',
          [
            scope.organizationId,
            scope.projectId,
            scope.workId,
            scope.branchId,
            JSON.stringify(source.nodes),
          ],
        );
      await client.query(
        'UPDATE works SET state=$4,version=version+1,approved_revision_id=$5,approved_hash=$6 WHERE organization_id=$1 AND project_id=$2 AND id=$3',
        [
          scope.organizationId,
          scope.projectId,
          scope.workId,
          input.to,
          transition.approval ? source.id : transition.newDraft ? null : work.approved_revision_id,
          transition.approval ? source.hash : transition.newDraft ? null : work.approved_hash,
        ],
      );
      await client.query(
        'INSERT INTO work_decisions(id,organization_id,project_id,work_id,version,from_state,to_state,revision_id,revision_hash,actor_id,reason) VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
        [
          scope.organizationId,
          scope.projectId,
          scope.workId,
          work.version + 1,
          work.state,
          input.to,
          revision.id,
          revision.hash,
          actor.userId,
          input.reason.trim(),
        ],
      );
      return {
        state: input.to,
        version: work.version + 1,
        revisionId: revision.id,
        hash: revision.hash,
      };
    });
  }
  async head(actor: Actor, scope: WorkScope) {
    return this.projects.run(actor, async (client) => {
      await this.authorize(client, actor, scope);
      const row = (
        await client.query<{ head_revision_id: string | null }>(
          'SELECT head_revision_id FROM work_branches WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND id=$4',
          [actor.organizationId, scope.projectId, scope.workId, scope.branchId],
        )
      ).rows[0];
      if (!row) throw new IdentityError(404, 'BRANCH_NOT_FOUND');
      return { head: row.head_revision_id, etag: headEtag(row.head_revision_id) };
    });
  }
  async revision(actor: Actor, scope: WorkScope, id: string) {
    return this.projects.run(actor, async (client) => {
      await this.authorize(client, actor, scope);
      return this.read(client, scope, id);
    });
  }
  async compare(actor: Actor, scope: WorkScope, from: string, to: string) {
    return this.projects.run(actor, async (client) => {
      await this.authorize(client, actor, scope);
      return {
        from,
        to,
        changes: diffSnapshots(
          (await this.read(client, scope, from)).nodes,
          (await this.read(client, scope, to)).nodes,
        ),
      };
    });
  }
  async save(
    actor: Actor,
    scope: WorkScope,
    expectedHead: string | null,
    input: SnapshotNode[] | { restore: string },
  ) {
    return this.projects.run(actor, async (client) => {
      await this.authorize(client, actor, scope, true);
      const work = await this.lockWork(client, scope);
      if (!['working', 'editing'].includes(work.state))
        throw new IdentityError(409, 'NEW_DRAFT_REQUIRED');
      const source = Array.isArray(input)
        ? undefined
        : await this.read(client, scope, input.restore);
      const nodes = source ? source.nodes : (input as SnapshotNode[]);
      try {
        validateSnapshot(nodes);
      } catch {
        throw new IdentityError(422, 'INVALID_WORK_AST');
      }
      const parents = [
        ...new Set([...(expectedHead ? [expectedHead] : []), ...(source ? [source.id] : [])]),
      ];
      try {
        const revision = await this.repository.snapshot(
          client,
          scope,
          expectedHead,
          nodes,
          parents,
        );
        if (source)
          await client.query(
            'UPDATE working_documents SET epoch=$5,version=version+1,nodes=$6 WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4',
            [
              scope.organizationId,
              scope.projectId,
              scope.workId,
              scope.branchId,
              randomUUID(),
              JSON.stringify(nodes),
            ],
          );
        return { ...revision, head: revision.id, etag: headEtag(revision.id) };
      } catch (error) {
        if (error instanceof Error && error.message === 'REVISION_HEAD_CONFLICT')
          throw new IdentityError(412, 'REVISION_HEAD_CONFLICT');
        if (error instanceof Error && error.message === 'STABLE_NODE_KIND_MISMATCH')
          throw new IdentityError(422, 'STABLE_NODE_KIND_MISMATCH');
        throw error;
      }
    });
  }
}
export const headEtag = (id: string | null) => '"head-' + (id ?? 'empty') + '"';
