import { diffSnapshots } from '@vega/domain';
import type { WorkScope } from '@vega/persistence';
import { Works } from './service.js';
import { IdentityError, type Actor } from '../identity/service.js';
export class RevisionHistory {
  constructor(readonly works: Works) {}
  list(actor: Actor, scope: WorkScope, cursor?: string) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.authorize(c, actor, scope);
      let cursorTime: string | null = null;
      if (cursor) {
        const row = (
          await c.query<{ created_at: string }>(
            'SELECT created_at::text AS created_at FROM work_revisions WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 AND id=$5',
            [scope.organizationId, scope.projectId, scope.workId, scope.branchId, cursor],
          )
        ).rows[0];
        if (!row) throw new IdentityError(404, 'REVISION_CURSOR_NOT_FOUND');
        cursorTime = row.created_at;
      }
      const rows = (
        await c.query(
          "SELECT r.id,r.canonical_hash AS hash,r.manifest->'parents' AS parents,r.created_at,a.actor_id AS author_id FROM work_revisions r LEFT JOIN revision_authors a ON a.revision_id=r.id WHERE r.organization_id=$1 AND r.project_id=$2 AND r.work_id=$3 AND r.branch_id=$4 AND ($5::uuid IS NULL OR (r.created_at,r.id)<($6::timestamptz,$5::uuid)) ORDER BY r.created_at DESC,r.id DESC LIMIT 51",
          [
            scope.organizationId,
            scope.projectId,
            scope.workId,
            scope.branchId,
            cursor ?? null,
            cursorTime,
          ],
        )
      ).rows;
      return { items: rows.slice(0, 50), nextCursor: rows.length > 50 ? rows[49]!.id : null };
    });
  }
  preview(actor: Actor, scope: WorkScope, revisionId: string) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.authorize(c, actor, scope);
      const work = await this.works.lockWork(c, scope);
      const branch = (
        await c.query<{ head_revision_id: string | null }>(
          'SELECT head_revision_id FROM work_branches WHERE id=$1',
          [scope.branchId],
        )
      ).rows[0]!;
      const target = await this.works.read(c, scope, revisionId);
      return {
        target,
        head: branch.head_revision_id,
        work,
        changes: branch.head_revision_id
          ? diffSnapshots(
              (await this.works.read(c, scope, branch.head_revision_id)).nodes,
              target.nodes,
            )
          : [],
      };
    });
  }
  async restore(
    actor: Actor,
    scope: WorkScope,
    input: { revisionId: string; expectedHead: string | null; expectedVersion: number },
  ) {
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.works.projects.load(c, actor, scope.projectId, 'works.read', true);
        await this.works.authorize(c, actor, scope, true);
        const work = await this.works.lockWork(c, scope);
        if (work.version !== input.expectedVersion)
          throw new IdentityError(412, 'WORK_VERSION_CONFLICT');
        // Existing lifecycle creates a fresh draft from approved/released/archived content.
        let head = input.expectedHead;
        if (!['working', 'editing'].includes(work.state)) {
          const branch = (
            await c.query<{ head_revision_id: string | null }>(
              'SELECT head_revision_id FROM work_branches WHERE id=$1',
              [scope.branchId],
            )
          ).rows[0]!;
          if (branch.head_revision_id !== head)
            throw new IdentityError(412, 'REVISION_HEAD_CONFLICT');
          if (!head) throw new IdentityError(409, 'HEAD_REQUIRED');
          const revision = await this.works.read(c, scope, head);
          const draft = await this.works.lifecycle(actor, scope, {
            to: 'working',
            expectedVersion: work.version,
            revisionId: revision.id,
            hash: revision.hash,
            reason: 'Restore preview confirmed',
          });
          head = draft.revisionId;
        }
        return this.works.save(actor, scope, head, { restore: input.revisionId });
      },
    );
  }
}
