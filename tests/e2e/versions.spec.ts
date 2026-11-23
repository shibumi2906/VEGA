import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import {
  RevisionHistory,
  WorkingDocuments,
  type Actor,
  type IdentityService,
} from '../../packages/application/dist/index.js';
import type { Pool } from '../../packages/persistence/src/index.js';
import { collaborationFixture } from '../recovery/collaboration/sync.js';
export async function verifyVersions(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  base: string,
  cookie: string,
) {
  const f = await collaborationFixture(pool, identity, actor),
    first = (await f.works.head(actor, f.scope)).head!,
    original = await f.works.revision(actor, f.scope, first),
    nodes = structuredClone(original.nodes);
  nodes.find((n) => n.id === f.block)!.position = 1;
  nodes.push({
    id: randomUUID(),
    parentId: nodes.find((n) => n.kind === 'root')!.id,
    kind: 'scene',
    position: 0,
    data: { type: 'action' },
    text: 'Новый блок',
  });
  const second = await f.works.save(actor, f.scope, first, nodes),
    diff = await f.works.compare(actor, f.scope, first, second.id);
  assert.ok(diff.changes.some((c) => c.nodeId === f.block && c.type === 'move'));
  assert.ok(!diff.changes.some((c) => c.nodeId === f.block && c.type === 'update'));
  await f.works.lifecycle(actor, f.scope, {
    to: 'editing',
    expectedVersion: 1,
    revisionId: second.id,
    hash: second.hash,
    reason: 'Review',
  });
  await f.works.lifecycle(actor, f.scope, {
    to: 'approved',
    expectedVersion: 2,
    revisionId: second.id,
    hash: second.hash,
    reason: 'Approved exact hash',
  });
  const history = new RevisionHistory(f.works),
    preview = await history.preview(actor, f.scope, first);
  assert.equal(preview.work.state, 'approved');
  const restored = await history.restore(actor, f.scope, {
    revisionId: first,
    expectedHead: second.id,
    expectedVersion: preview.work.version,
  });
  assert.notEqual(restored.id, first);
  assert.notEqual(
    (await new WorkingDocuments(f.works).open(actor, f.scope)).epoch,
    f.document.epoch,
  );
  assert.equal((await f.works.revision(actor, f.scope, second.id)).hash, second.hash);
  const list = await history.list(actor, f.scope);
  assert.ok(list.items.some((i) => i.id === restored.id && i.author_id === actor.userId));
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
    page.on('response', async (r) => {
      if (r.url().includes('/history') && r.status() >= 400)
        console.log('HISTORY_HTTP', r.status(), await r.text());
    });
    page.on('pageerror', (e) => console.log('PAGE_ERROR', String(e)));
    await page.goto(base + '/?project=' + f.scope.projectId + '&section=text');
    await page
      .getByRole('region', { name: 'Совместный сценарий' })
      .getByRole('button', { name: 'Collaboration', exact: true })
      .click();
    const section = page.getByRole('region', { name: 'История редакций' });
    await section.getByRole('button', { name: first, exact: true }).click();
    await section.getByRole('button', { name: 'Сравнить с HEAD' }).click();
    await expect(section.getByLabel('Типизированные изменения')).toContainText('changes');
    await section.getByRole('button', { name: 'Предпросмотр восстановления' }).click();
    await expect(
      section.getByRole('button', { name: 'Восстановить выбранную редакцию', exact: true }),
    ).toBeDisabled();
    await section.getByLabel('Подтверждаю восстановление выбранной редакции').check();
    await section
      .getByRole('button', { name: 'Восстановить выбранную редакцию', exact: true })
      .click();
    await expect(section.getByRole('status')).toContainText('Создана новая редакция');
  } finally {
    await context.close();
    await browser.close();
  }
}
