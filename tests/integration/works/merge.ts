import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import {
  BranchMerge,
  Works,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { WorksRepository, type Pool } from '../../../packages/persistence/src/index.js';
import { mergeSnapshots, type SnapshotNode } from '../../../packages/domain/dist/index.js';
import { jobFixture } from '../../recovery/jobs/leases.js';
export async function verifyMerge(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  base: string,
  cookie: string,
) {
  const fixture = await jobFixture(pool, identity, actor),
    works = new Works(pool, identity),
    merge = new BranchMerge(works);
  const scope = await works.projects.run(actor, (c) =>
    new WorksRepository().create(c, actor.organizationId, fixture.projectId, 'Merge acceptance'),
  );
  const root = randomUUID(),
    a = randomUUID(),
    b = randomUUID();
  const nodes: SnapshotNode[] = [
    { id: root, parentId: null, kind: 'root', position: 0, data: {} },
    ...[a, b].map((id, position) => ({
      id,
      parentId: root,
      kind: 'scene' as const,
      position,
      data: { type: 'dialogue' },
      text: 'Исходный диалог ' + position,
    })),
  ];
  const initial = await works.save(actor, scope, null, nodes),
    fork = await merge.fork(actor, scope, { name: 'Alternative', revisionId: initial.id }),
    other = { ...scope, branchId: fork.id };
  const target = structuredClone(nodes),
    source = structuredClone(nodes);
  target[1]!.text = 'Изменение первой сцены';
  source[2]!.text = 'Изменение второй сцены';
  const t = await works.save(actor, scope, initial.id, target),
    s = await works.save(actor, other, initial.id, source);
  const preview = await merge.preview(actor, scope, { sourceBranchId: fork.id, choices: {} });
  assert.equal(preview.base, initial.id);
  assert.equal(preview.ready, true);
  const result = await merge.commit(actor, scope, {
    sourceBranchId: fork.id,
    choices: {},
    token: preview.token,
  });
  assert.deepEqual(result.parents, [t.id, s.id]);
  const merged = await works.revision(actor, scope, result.id);
  assert.equal(merged.nodes.find((n) => n.id === a)!.text, target[1]!.text);
  assert.equal(merged.nodes.find((n) => n.id === b)!.text, source[2]!.text);
  assert.deepEqual(
    (await works.revision(actor, scope, t.id)).nodes,
    target.slice().sort((x, y) => x.id.localeCompare(y.id)),
  );
  await assert.rejects(
    merge.commit(actor, scope, { sourceBranchId: fork.id, choices: {}, token: preview.token }),
    /MERGE_PREVIEW_STALE/,
  );
  const conflicting = structuredClone(nodes);
  conflicting[1]!.text = 'Другой вариант';
  const conflict = mergeSnapshots(nodes, target, conflicting);
  assert.equal(conflict.ready, false);
  assert.equal(conflict.conflicts[0]!.field, 'text');
  assert.equal(
    mergeSnapshots(nodes, target, conflicting, { [a + '/text']: 'source' }).nodes.find(
      (n) => n.id === a,
    )!.text,
    'Другой вариант',
  );
  const deleted = nodes.filter((n) => n.id !== a),
    deletion = mergeSnapshots(nodes, deleted, target);
  assert.equal(deletion.ready, false);
  assert.equal(deletion.conflicts[0]!.field, 'node');
  assert.ok(
    mergeSnapshots(nodes, deleted, target, { [a + '/node']: 'source' }).nodes.some(
      (n) => n.id === a,
    ),
  );
  const moved = structuredClone(nodes);
  moved[1]!.position = 1;
  moved[2]!.position = 0;
  const typed = structuredClone(nodes);
  typed[1]!.data.type = 'action';
  assert.equal(mergeSnapshots(nodes, moved, typed).ready, true);
  const added = (text: string) => ({
    id: randomUUID(),
    parentId: root,
    kind: 'scene' as const,
    position: 2,
    data: { type: 'action' },
    text,
  });
  const additionsLeft = [...nodes, added('Left addition')],
    additionsRight = [...nodes, added('Right addition')];
  assert.equal(mergeSnapshots(nodes, additionsLeft, additionsRight).ready, false);
  assert.equal(
    mergeSnapshots(nodes, additionsLeft, additionsRight, { [root + '/structure']: 'target' }).ready,
    true,
  );
  const next = structuredClone(source);
  next[1]!.text = 'Спорная реплика';
  await works.save(actor, other, s.id, next);
  const browser = await chromium.launch({
    ...(process.env.CI ? {} : { channel: 'chrome' }),
    headless: true,
  });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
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
    await page.goto(base + '/?project=' + scope.projectId);
    await page
      .getByRole('region', { name: 'Совместный сценарий' })
      .getByRole('button', { name: 'Merge acceptance', exact: true })
      .first()
      .click();
    const section = page.getByRole('region', { name: 'Слияние веток' });
    await expect(section.getByLabel('Исходная ветка').locator('option')).toHaveCount(2);
    // The list can open either branch; select the other one by its displayed name.
    const options = await section.getByLabel('Исходная ветка').locator('option').allTextContents();
    await section
      .getByLabel('Исходная ветка')
      .selectOption({ label: options.find((v) => v === 'Alternative' || v === 'main')! });
    await section.getByRole('button', { name: 'Проверить слияние' }).click();
    await expect(
      section.getByRole('button', { name: 'Создать объединённую редакцию' }),
    ).toBeDisabled();
    await section.getByRole('radio', { name: 'Исходная ветка', exact: true }).first().check();
    await section.getByRole('button', { name: 'Проверить слияние' }).click();
    await section.getByLabel('Подтверждаю результат слияния двух редакций').check();
    await section.getByRole('button', { name: 'Создать объединённую редакцию' }).click();
    await expect(section.getByRole('status')).toContainText('Создана редакция');
  } finally {
    await browser.close();
  }
  const leftBranch = await merge.fork(actor, scope, { name: 'Criss-cross left', revisionId: t.id }),
    rightBranch = await merge.fork(actor, scope, { name: 'Criss-cross right', revisionId: s.id });
  await works.projects.run(actor, async (c) => {
    await works.repository.snapshot(c, { ...scope, branchId: leftBranch.id }, t.id, target, [
      t.id,
      s.id,
    ]);
    await works.repository.snapshot(c, { ...scope, branchId: rightBranch.id }, s.id, source, [
      s.id,
      t.id,
    ]);
  });
  await assert.rejects(
    merge.preview(
      actor,
      { ...scope, branchId: leftBranch.id },
      { sourceBranchId: rightBranch.id, choices: {} },
    ),
    /MERGE_BASE_AMBIGUOUS/,
  );
  await works.projects
    .run(actor, async (c) => {
      assert.equal(
        (await c.query('SELECT choices FROM merge_provenance WHERE revision_id=$1', [result.id]))
          .rowCount,
        1,
      );
      await assert.rejects(
        c.query("UPDATE merge_provenance SET choices='{}' WHERE revision_id=$1", [result.id]),
      );
    })
    .catch((e) => {
      if (!String(e).includes('current transaction is aborted')) throw e;
    });
}
