import assert from 'node:assert/strict';
import {
  EditorialTasks,
  Collaboration,
  Comments,
  Continuity,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { collaborationFixture } from './sync.js';
import { canonFixture } from '../../integration/canon/versions.js';
export async function verifyTasks(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  outsider: Actor,
) {
  const f = await collaborationFixture(pool, identity, actor),
    sync = new Collaboration(f.works),
    comments = new Comments(sync),
    tasks = new EditorialTasks(f.works.projects);
  await sync.exchange(actor, f.scope, { documentId: f.document.id, epoch: f.document.epoch });
  const thread = await comments.create(actor, f.scope, {
    documentId: f.document.id,
    epoch: f.document.epoch,
    revisionId: (await f.works.head(actor, f.scope)).head!,
    nodeId: f.block,
    start: 0,
    end: 4,
    body: 'Задача из комментария',
  });
  const task = await tasks.create(actor, f.scope.projectId, {
    title: 'Исправить',
    ownerId: actor.userId,
    priority: 'high',
    dueAt: '2026-12-01T12:00:00Z',
    source: { threadId: thread.id, workId: f.scope.workId },
  });
  await assert.rejects(
    tasks.create(actor, f.scope.projectId, {
      title: 'Secret',
      ownerId: outsider.userId,
      priority: 'normal',
      source: { threadId: thread.id, workId: f.scope.workId },
    }),
    /OWNER_NOT_AVAILABLE/,
  );
  await tasks.update(actor, f.scope.projectId, task.id, { expectedVersion: 1, status: 'done' });
  const work = await f.works.projects.run(
    actor,
    async (c) =>
      (await c.query<{ state: string }>('SELECT state FROM works WHERE id=$1', [f.scope.workId]))
        .rows[0]!,
  );
  assert.equal(work.state, 'working');
  await tasks.notifications.settings(actor, true);
  const before = (await tasks.notifications.list(actor)).items.length;
  await f.works.projects.run(actor, (c) =>
    tasks.notifications.enqueue(c, {
      organizationId: actor.organizationId,
      projectId: f.scope.projectId,
      workId: f.scope.workId,
      recipientId: actor.userId,
      eventId: task.id,
      kind: 'task_assigned',
      taskId: task.id,
    }),
  );
  assert.equal((await tasks.notifications.list(actor)).items.length, before);
  assert.equal((await tasks.notifications.list(outsider)).items.length, 0);
  const delivered = await tasks.notifications.deliver(actor);
  assert.ok(delivered.delivered >= 1);
  assert.equal((await tasks.notifications.deliver(actor)).delivered, 0);
  const canon = await canonFixture(pool, identity, actor),
    input = {
      branchId: canon.branchId,
      subjectVersionId: canon.entity.versionId,
      predicate: 'color',
      value: { type: 'string' as const, value: 'red' },
      time: { calendar: 'story', unit: 'day' as const, from: 0, to: 10 },
      sources: [{ kind: 'user' as const, id: actor.userId }],
    };
  await canon.canon.fact(actor, canon.projectId, input);
  await canon.canon.fact(actor, canon.projectId, {
    ...input,
    value: { type: 'string', value: 'blue' },
  });
  const check = await new Continuity(canon.canon).check(actor, canon.projectId, canon.branchId);
  assert.ok(check.issues.length);
  const issueTask = await tasks.create(actor, canon.projectId, {
    title: 'Проверить конфликт',
    ownerId: actor.userId,
    priority: 'normal',
    source: { checkId: check.id, issueIndex: 0 },
  });
  assert.ok((await tasks.list(actor, canon.projectId)).items.some((t) => t.id === issueTask.id));
}
