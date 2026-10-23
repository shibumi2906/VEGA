import { Works } from '../../works/service.js';
import { randomUUID } from 'node:crypto';
import { Projects } from '../../projects/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
import { Notifications } from './notifications.js';
export interface TaskInput {
  title: string;
  ownerId: string;
  dueAt?: string;
  priority: 'low' | 'normal' | 'high';
  source:
    | { threadId: string; workId: string }
    | { checkId: string; issueIndex: number }
    | { impactReportId: string; workId: string }
    | { revisionId: string; nodeId: string; branchId: string; workId: string };
}
export class EditorialTasks {
  readonly notifications: Notifications;
  constructor(readonly projects: Projects) {
    this.notifications = new Notifications(projects);
  }
  async create(actor: Actor, projectId: string, input: TaskInput) {
    if (
      !input.title?.trim() ||
      input.title.length > 300 ||
      !['low', 'normal', 'high'].includes(input.priority) ||
      (input.dueAt && !Number.isFinite(Date.parse(input.dueAt)))
    )
      throw new IdentityError(422, 'TASK_INVALID');
    return this.projects.run(actor, async (c) => {
      const project = await this.projects.load(c, actor, projectId, 'projects.read', true);
      if (project.status !== 'active') throw new IdentityError(409, 'PROJECT_NOT_ACTIVE');
      const source = input.source,
        workId = 'workId' in source ? source.workId : undefined;
      const scope = {
        organizationId: actor.organizationId,
        projectId,
        ...(workId ? { workId } : {}),
      };
      if (!(await this.projects.access.check(this.projects.principal(actor), 'works.write', scope)))
        throw new IdentityError(403, 'ACCESS_DENIED');
      if ('revisionId' in source) {
        const works = new Works(this.projects.pool, this.projects.identity),
          scope = {
            organizationId: actor.organizationId,
            projectId,
            workId: source.workId,
            branchId: source.branchId,
          };
        await works.authorize(c, actor, scope, true);
        const revision = await works.read(c, scope, source.revisionId);
        if (!revision.nodes.some((n) => n.id === source.nodeId))
          throw new IdentityError(404, 'TASK_SOURCE_NOT_FOUND');
      } else if ('threadId' in source) {
        if (
          !(
            await c.query(
              'SELECT id FROM comment_threads WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND id=$4',
              [actor.organizationId, projectId, source.workId, source.threadId],
            )
          ).rowCount
        )
          throw new IdentityError(404, 'TASK_SOURCE_NOT_FOUND');
      } else if ('impactReportId' in source) {
        if (
          !(
            await c.query(
              'SELECT 1 FROM impact_reports WHERE organization_id=$1 AND project_id=$2 AND id=$3',
              [actor.organizationId, projectId, source.impactReportId],
            )
          ).rowCount
        )
          throw new IdentityError(404, 'TASK_SOURCE_NOT_FOUND');
      } else {
        const check = (
          await c.query<{ issues: unknown[] }>(
            'SELECT issues FROM canon_checks WHERE organization_id=$1 AND project_id=$2 AND id=$3',
            [actor.organizationId, projectId, source.checkId],
          )
        ).rows[0];
        if (
          !check ||
          !Number.isInteger(source.issueIndex) ||
          source.issueIndex < 0 ||
          source.issueIndex >= check.issues.length
        )
          throw new IdentityError(404, 'TASK_SOURCE_NOT_FOUND');
      }
      if (
        !(
          await c.query(
            "SELECT u.id FROM users u JOIN memberships m ON m.user_id=u.id AND m.organization_id=u.organization_id WHERE u.organization_id=$1 AND u.id=$2 AND u.state='active' AND m.state='active'",
            [actor.organizationId, input.ownerId],
          )
        ).rowCount ||
        !(await this.projects.access.check(
          { kind: 'user', organizationId: actor.organizationId, id: input.ownerId },
          'works.read',
          scope,
        ))
      )
        throw new IdentityError(422, 'OWNER_NOT_AVAILABLE');
      const id = randomUUID();
      await c.query(
        'INSERT INTO editorial_tasks(id,organization_id,project_id,work_id,thread_id,check_id,issue_index,owner_id,title,due_at,priority,created_by,impact_report_id,source_revision_id,source_node_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)',
        [
          id,
          actor.organizationId,
          projectId,
          workId ?? null,
          'threadId' in source ? source.threadId : null,
          'checkId' in source ? source.checkId : null,
          'issueIndex' in source ? source.issueIndex : null,
          input.ownerId,
          input.title,
          input.dueAt ?? null,
          input.priority,
          actor.userId,
          'impactReportId' in source ? source.impactReportId : null,
          'revisionId' in source ? source.revisionId : null,
          'nodeId' in source ? source.nodeId : null,
        ],
      );
      await this.notifications.enqueue(c, {
        organizationId: actor.organizationId,
        projectId,
        ...(workId ? { workId } : {}),
        recipientId: input.ownerId,
        eventId: id,
        kind: 'task_assigned',
        taskId: id,
      });
      return { id, version: 1 };
    });
  }
  async list(actor: Actor, projectId: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'projects.read');
      const rows = (
        await c.query<{ id: string; work_id: string | null }>(
          'SELECT * FROM editorial_tasks WHERE project_id=$1 ORDER BY id DESC LIMIT 100',
          [projectId],
        )
      ).rows;
      const items = [];
      for (const row of rows)
        if (await this.notifications.visible(actor, projectId, row.work_id)) items.push(row);
      return { items };
    });
  }
  async update(
    actor: Actor,
    projectId: string,
    id: string,
    input: { expectedVersion: number; status: 'open' | 'done' | 'cancelled' },
  ) {
    return this.projects.run(actor, async (c) => {
      const project = await this.projects.load(c, actor, projectId, 'projects.read', true);
      if (project.status !== 'active') throw new IdentityError(409, 'PROJECT_NOT_ACTIVE');
      const row = (
        await c.query<{ work_id: string | null }>(
          'SELECT work_id FROM editorial_tasks WHERE project_id=$1 AND id=$2',
          [projectId, id],
        )
      ).rows[0];
      if (!row) throw new IdentityError(404, 'TASK_NOT_FOUND');
      await this.projects.access.require(c, this.projects.principal(actor), 'works.write', {
        organizationId: actor.organizationId,
        projectId,
        ...(row.work_id ? { workId: row.work_id } : {}),
      });
      if (!['open', 'done', 'cancelled'].includes(input.status))
        throw new IdentityError(422, 'TASK_INVALID');
      if (
        !(
          await c.query(
            'UPDATE editorial_tasks SET status=$3,version=version+1 WHERE id=$1 AND project_id=$2 AND version=$4',
            [id, projectId, input.status, input.expectedVersion],
          )
        ).rowCount
      )
        throw new IdentityError(412, 'TASK_VERSION_CONFLICT');
      return { id, version: input.expectedVersion + 1 };
    });
  }
}
