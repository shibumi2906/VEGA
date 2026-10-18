import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import {
  Collaboration,
  Comments,
  EditorialTasks,
  Events,
  RevisionHistory,
  screenplayReport,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { WorksRepository, type Pool } from '../../../packages/persistence/src/index.js';
import {
  orderedBlocks,
  applySceneCommand,
} from '../../../packages/domain/dist/screenplay/index.js';
import { paginateScreenplay } from '../../../packages/rendering/dist/screenplay/index.js';
import { handleOutbox } from '../../../apps/worker/dist/handlers/outbox.handler.js';
import { collaborationFixture } from '../../recovery/collaboration/sync.js';
export async function verifyStageConsistency(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  contractor: Actor,
  base: string,
  cookie: string,
) {
  const f = await collaborationFixture(pool, identity, actor),
    sync = new Collaboration(f.works),
    input = { documentId: f.document.id, epoch: f.document.epoch };
  await sync.exchange(actor, f.scope, input);
  const snapshot = await sync.snapshot(actor, f.scope, {
    ...input,
    sequence: 0,
    expectedHead: (await f.works.head(actor, f.scope)).head,
  });
  const events = new Events(pool),
    event = (await events.pending(actor)).find(
      (e) => e.type === 'works.revision.created' && e.aggregate_id === snapshot.id,
    )!;
  assert.equal(event.type, 'works.revision.created');
  await assert.rejects(
    events.consume(actor, { ...event, correlation_id: 'forged' }),
    /EVENT_INVALID/,
  );
  await assert.rejects(
    events.consume(actor, { ...event, payload: { ...event.payload, hash: '0'.repeat(64) } }),
    /EVENT_INVALID/,
  );
  await handleOutbox(events, actor);
  assert.equal((await events.consume(actor, event)).outcome, 'duplicate');
  await f.works.projects.run(actor, async (c) => {
    assert.equal(
      (
        await c.query('SELECT effect_count FROM revision_projection WHERE revision_id=$1', [
          snapshot.id,
        ])
      ).rows[0].effect_count,
      1,
    );
    assert.equal(
      (
        await c.query(
          "SELECT count(*)::int AS n FROM audit_events WHERE target_kind='revision' AND target_id=$1",
          [snapshot.id],
        )
      ).rows[0].n,
      1,
    );
  });
  const replay = await sync.snapshot(actor, f.scope, {
    ...input,
    sequence: 0,
    expectedHead: snapshot.id,
  });
  assert.equal(replay.id, snapshot.id);
  const saved = await f.works.save(
    actor,
    f.scope,
    snapshot.id,
    (await f.works.revision(actor, f.scope, snapshot.id)).nodes,
  );
  await assert.rejects(
    sync.snapshot(actor, f.scope, { ...input, sequence: 0, expectedHead: saved.id }),
    /BARRIER_HEAD_MOVED/,
  );
  // A thread-level task must obey the stage-24 work-scoped grant, without project-wide write.
  const thread = await new Comments(sync).create(actor, f.scope, {
    ...input,
    revisionId: snapshot.id,
    nodeId: f.block,
    start: 0,
    end: 4,
    body: 'Проверка стыка',
  });
  await f.works.projects.run(actor, async (c) => {
    for (const action of ['projects.read', 'works.read', 'works.write'])
      await c.query(
        "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,work_id,created_by) VALUES($1,$2,'user',$3,$4,'allow',$5,$6,$7)",
        [
          randomUUID(),
          actor.organizationId,
          contractor.userId,
          action,
          f.scope.projectId,
          action === 'projects.read' ? null : f.scope.workId,
          actor.userId,
        ],
      );
  });
  const tasks = new EditorialTasks(f.works.projects),
    task = await tasks.create(contractor, f.scope.projectId, {
      title: 'Scoped task',
      ownerId: contractor.userId,
      priority: 'normal',
      source: { threadId: thread.id, workId: f.scope.workId },
    });
  await tasks.update(contractor, f.scope.projectId, task.id, {
    expectedVersion: 1,
    status: 'done',
  });
  const other = await f.works.projects.run(actor, (c) =>
    new WorksRepository().create(c, actor.organizationId, f.scope.projectId, 'Private work'),
  );
  await assert.rejects(
    tasks.create(contractor, f.scope.projectId, {
      title: 'Foreign',
      ownerId: contractor.userId,
      priority: 'normal',
      source: { threadId: thread.id, workId: other.workId },
    }),
    /ACCESS_DENIED/,
  );
  // Trees from stage 33 use sibling-relative positions, never a global position sort.
  const root = randomUUID(),
    a = randomUUID(),
    b = randomUUID();
  const tree = [
    { id: root, parentId: null, kind: 'root', position: 0, data: {}, text: '' },
    {
      id: a,
      parentId: root,
      kind: 'scene',
      position: 1,
      data: {},
      text: 'A',
    },
    {
      id: randomUUID(),
      parentId: a,
      kind: 'shot',
      position: 0,
      data: { type: 'action' },
      text: 'AA',
    },
    {
      id: b,
      parentId: root,
      kind: 'scene',
      position: 0,
      data: {},
      text: 'B',
    },
    {
      id: randomUUID(),
      parentId: b,
      kind: 'shot',
      position: 1,
      data: { type: 'action' },
      text: 'BB',
    },
  ];
  assert.equal(screenplayReport(tree).scenes, 2);
  assert.deepEqual(
    orderedBlocks([tree[2]!]).map((n) => n.text),
    ['AA'],
  );
  assert.deepEqual(
    orderedBlocks(tree).map((n) => n.text),
    ['B', 'BB', 'A', 'AA'],
  );
  assert.equal(
    paginateScreenplay(tree)
      .flatMap((p) => p.lines)
      .map((l) => l.text)
      .join(''),
    'BBBAAA',
  );
  const before = structuredClone(tree);
  assert.throws(
    () => applySceneCommand(tree, { type: 'moveScene', nodeId: a, beforeId: b }),
    /SCENE_PROFILE_REQUIRES_FLAT_BLOCKS/,
  );
  assert.deepEqual(tree, before);
  const h = await collaborationFixture(pool, identity, actor),
    history = new RevisionHistory(h.works),
    content = (await h.works.revision(actor, h.scope, (await h.works.head(actor, h.scope)).head!))
      .nodes;
  let latest = (await h.works.head(actor, h.scope)).head!;
  for (let i = 0; i < 51; i++) latest = (await h.works.save(actor, h.scope, latest, content)).id;
  const pageOne = await history.list(actor, h.scope);
  assert.equal(pageOne.items.length, 50);
  assert.equal(pageOne.items[0]!.id, latest);
  assert.ok(pageOne.nextCursor);
  const pageTwo = await history.list(actor, h.scope, pageOne.nextCursor);
  assert.equal(pageTwo.items.length, 2);
  assert.equal(new Set([...pageOne.items, ...pageTwo.items].map((r) => r.id)).size, 52);
  await assert.rejects(history.list(actor, h.scope, snapshot.id), /REVISION_CURSOR_NOT_FOUND/);
  // Assigned approver retains read/approve, but has no write: the history UI must remain usable.
  await f.works.lifecycle(actor, f.scope, {
    to: 'editing',
    expectedVersion: 1,
    revisionId: saved.id,
    hash: saved.hash,
    reason: 'Review exact revision',
  });
  await f.works.projects.run(actor, (c) =>
    c.query(
      "DELETE FROM access_grants WHERE project_id=$1 AND principal_id=$2 AND action='works.write'",
      [f.scope.projectId, actor.userId],
    ),
  );
  assert.equal(
    await f.works.projects.access.check(f.works.projects.principal(actor), 'works.write', f.scope),
    false,
  );
  const browser = await chromium.launch({
      ...(process.env.CI ? {} : { channel: 'chrome' }),
      headless: true,
    }),
    context = await browser.newContext({ ignoreHTTPSErrors: true });
  try {
    await context.addCookies([
      {
        name: '__Host-vega_session',
        value: cookie.split('=')[1]!,
        url: base,
        secure: true,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    const page = await context.newPage();
    await page.goto(base + '/?project=' + f.scope.projectId);
    await page
      .getByRole('button', { name: 'История и чтение: Collaboration', exact: true })
      .click();
    const section = page.getByRole('region', { name: 'История редакций' });
    await section.getByRole('button', { name: saved.id, exact: true }).click();
    await section.getByRole('button', { name: 'Прочитать точную редакцию' }).click();
    await expect(section.getByLabel('Содержимое точной редакции')).toContainText('Маяк');
    await expect(
      section.getByRole('button', { name: 'Создать сохранённую редакцию' }),
    ).toBeDisabled();
    await section.getByRole('button', { name: 'Предпросмотр восстановления' }).click();
    await section.getByRole('button', { name: 'Применить решение к точной версии' }).click();
    await expect(section.getByRole('status')).toContainText('Утверждён точный hash ' + saved.hash);
  } finally {
    await context.close();
    await browser.close();
  }
  const immutable = await f.works.revision(actor, f.scope, saved.id);
  assert.equal(immutable.hash, saved.hash);
}
