import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  Search,
  LocalLsa,
  semanticScore,
  ImageSearch,
  Reports,
  Releases,
  Layouts,
  safeCsv,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { WorksRepository, type Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { aiFixture } from '../ai/fixture.js';
import { visualFixture } from '../visual/bible.js';
export async function verifySearch(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
  other: Actor,
  base: string,
  cookie: string,
) {
  const f = await aiFixture(pool, identity, actor),
    search = new Search(f.works),
    repo = new WorksRepository(),
    docs = [
      'doctor physician hospital medicine',
      'doctor treats patient hospital',
      'physician heals patient medicine',
      'cat kitten fur pet',
      'kitten cat playful pet',
      'dog canine barks pet',
    ],
    refs = [];
  for (const text of docs) {
    refs.push(
      await f.works.projects.run(actor, async (c) => {
        const scope = await repo.create(c, actor.organizationId, f.project.id, 'Search fixture'),
          root = randomUUID(),
          node = randomUUID(),
          revision = await repo.snapshot(c, scope, null, [
            { id: root, parentId: null, kind: 'root', position: 0, data: {} },
            { id: node, parentId: root, kind: 'beat', position: 0, data: { locale: 'en' }, text },
          ]);
        return { scope, node, revision };
      }),
    );
  }
  await search.rebuild(actor, f.project.id);
  const plain = await search.query(actor, 'physician', { projectId: f.project.id });
  assert.equal(plain.total, 2);
  const semantic = await search.query(actor, 'physician', {
    projectId: f.project.id,
    mode: 'semantic',
  });
  assert.ok(semantic.items.some((r) => r.snippet === 'doctor treats patient hospital'));
  assert.ok(semantic.modelId);
  const hidden = refs[1]!;
  const denial = await f.works.projects.access.create(actor, {
    principalKind: 'user',
    principalId: actor.userId,
    action: 'works.read',
    effect: 'deny',
    scope: { projectId: f.project.id, workId: hidden.scope.workId },
    expiresAt: null,
  });
  const denied = await search.query(actor, 'doctor', { projectId: f.project.id, mode: 'semantic' });
  assert.ok(!denied.items.some((r) => r.workId === hidden.scope.workId));
  assert.ok(!JSON.stringify(denied).includes('doctor treats patient hospital'));
  await f.works.projects.access.revoke(actor, denial.id);
  const before = await search.query(actor, 'physician', { projectId: f.project.id });
  await search.rebuild(actor, f.project.id);
  assert.deepEqual(
    (await search.query(actor, 'physician', { projectId: f.project.id })).items,
    before.items,
  );
  const newest = refs[0]!;
  await f.works.projects.run(actor, (c) =>
    repo.snapshot(c, newest.scope, newest.revision.id, [
      { id: randomUUID(), parentId: null, kind: 'root', position: 0, data: {}, text: 'new source' },
    ]),
  );
  assert.equal(
    (await search.query(actor, 'physician', { projectId: f.project.id })).total,
    1,
    'stale projection never exposes old source',
  );
  const lsa = new LocalLsa(),
    m = lsa.fit(docs),
    q = m.query('physician');
  assert.ok(semanticScore(q, m.embeddings[1]!) > semanticScore(q, m.embeddings[3]!));
  const visual = await visualFixture(pool, identity, actor, storage),
    duplicate = await visual.add(),
    images = new ImageSearch(visual.rights),
    found = await images.query(actor, visual.project.id, visual.asset.versionId);
  assert.ok(found.items.some((r) => r.versionId === duplicate.versionId && r.similarity === 1));
  assert.equal(found.legalConclusion, false);
  await assert.rejects(images.query(actor, f.project.id, visual.asset.versionId), /NOT_FOUND/);
  assert.equal((await search.query(other, 'physician', { mode: 'semantic' })).total, 0);
  await assert.rejects(
    images.query(other, visual.project.id, visual.asset.versionId),
    /ACCESS_DENIED|NOT_FOUND/,
  );
  const reports = new Reports(new Releases(new Layouts(visual.rights))),
    csv = safeCsv([{ title: '=SUM(A1:A9)', source: 'quoted, source' }]);
  assert.ok(csv.includes("'=SUM"));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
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
    await page.goto(base + '/?project=' + f.project.id);
    const panel = page.getByTestId('search');
    await expect(panel).toBeVisible();
    await panel.getByLabel('Запрос', { exact: true }).fill('physician');
    const response = page.waitForResponse((r) => new URL(r.url()).pathname === '/v1/search');
    await panel.getByRole('button', { name: 'Найти', exact: true }).click();
    assert.equal((await response).status(), 200);
    await expect(panel.getByText('Найдено: 1', { exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'Открыть точную версию' }).click();
    await expect(panel.getByLabel('Точный источник')).toContainText(
      'physician heals patient medicine',
    );
    await panel.getByRole('button', { name: 'Создать задачу' }).click();
    await expect(panel.getByRole('status')).toContainText('Задача создана');
    const tasks = await reports.get(actor, f.project.id, 'tasks');
    assert.ok(tasks.items.some((t) => t.source_revision_id));
    const reportCsv = await reports.csv(actor, f.project.id, 'tasks');
    assert.ok(reportCsv.csv.includes('Проверить найденный фрагмент'));
    await panel.getByRole('button', { name: 'Открыть отчёт' }).click();
    await expect(panel.getByLabel('Строки отчёта')).toContainText('Проверить найденный фрагмент');
    await panel.getByRole('button', { name: 'Открыть источник отчёта', exact: true }).click();
    await expect(panel.getByLabel('Точный источник')).toContainText(
      'physician heals patient medicine',
    );
    await panel.getByRole('button', { name: 'Создать задачу по отчёту', exact: true }).click();
    await expect(panel.getByRole('status')).toContainText('Задача по отчёту создана');
    await mkdir('artifacts/stage137', { recursive: true });
    await panel.screenshot({ path: 'artifacts/stage137/search-reports.png' });
  } finally {
    await browser.close();
  }
}
