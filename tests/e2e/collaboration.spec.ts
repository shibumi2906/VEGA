import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { collaborationFixture } from '../recovery/collaboration/sync.js';
import type { Pool } from '../../packages/persistence/src/index.js';
import type { Actor, IdentityService } from '../../packages/application/dist/index.js';
export async function verifyOffline(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  base: string,
  cookie: string,
) {
  const f = await collaborationFixture(pool, identity, actor);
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
    let page = await context.newPage();
    const open = async () => {
      await page.goto(base + '/?project=' + f.scope.projectId + '&section=text');
      await page
        .getByRole('region', { name: 'Совместный сценарий' })
        .getByRole('button', { name: 'Collaboration', exact: true })
        .click();
      await expect(
        page.getByRole('region', { name: 'Общий рабочий документ' }).getByRole('status'),
      ).toContainText('В облаке');
    };
    await open();
    const room = () => page.getByRole('region', { name: 'Общий рабочий документ' }),
      text = () => room().getByLabel('Текст ' + f.block);
    await text().fill('Подтверждено');
    await expect(room().getByRole('status')).toContainText('В облаке');
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await text().fill('Подтверждено + offline');
    await expect(room().getByRole('status')).toContainText('буфер');
    // IndexedDB write must commit before closing, rather than relying on unload.
    await page.waitForFunction(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const r = indexedDB.open('vega-recent-text-v1');
        r.onsuccess = () => resolve(r.result);
      });
      const value = await new Promise<unknown[]>((resolve) => {
        const r = db.transaction('buffers').objectStore('buffers').getAll();
        r.onsuccess = () => resolve(r.result);
      });
      db.close();
      return value.length > 0;
    });
    await page.waitForTimeout(200);
    await page.close();
    await context.setOffline(false);
    page = await context.newPage();
    await open();
    await expect(text()).toHaveValue('Подтверждено + offline');
    await expect(room().getByRole('status')).toContainText('В облаке');
    const state = await f.works.projects.run(
      actor,
      async (c) =>
        (
          await c.query<{ nodes: { id: string; text: string }[] }>(
            'SELECT nodes FROM working_documents WHERE id=$1',
            [f.document.id],
          )
        ).rows[0]!,
    );
    assert.equal(state.nodes.find((n) => n.id === f.block)!.text, 'Подтверждено + offline');
    const oldEpoch = f.document.epoch;
    const head = (await f.works.head(actor, f.scope)).head!;
    await f.works.save(actor, f.scope, head, { restore: head });
    await page.reload();
    await page
      .getByRole('region', { name: 'Совместный сценарий' })
      .getByRole('button', { name: 'Collaboration', exact: true })
      .click();
    await expect(room().getByRole('status')).toContainText('Эпоха изменилась');
    await room().getByRole('button', { name: 'Экспортировать локальный буфер' }).click();
    await expect(room().getByLabel('Локальный буфер', { exact: true })).toContainText(oldEpoch);
    await expect(room().getByLabel('Локальный буфер', { exact: true })).toContainText(
      '"recovery":true',
    );
  } finally {
    await context.close();
    await browser.close();
  }
}
