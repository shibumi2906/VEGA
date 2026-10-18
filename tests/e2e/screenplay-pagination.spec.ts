import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { chromium, expect } from '@playwright/test';
import {
  paginateScreenplay,
  locatePage,
  screenplayProfile,
} from '../../packages/rendering/dist/screenplay/index.js';
import {
  WorkingDocuments,
  type Actor,
  type IdentityService,
} from '../../packages/application/dist/index.js';
import type { Pool } from '../../packages/persistence/src/index.js';
import { collaborationFixture } from '../recovery/collaboration/sync.js';
export async function verifyPagination(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  base: string,
  cookie: string,
) {
  const f = await collaborationFixture(pool, identity, actor),
    text =
      'Длинная реплика без потери символов. '.repeat(150) + '\nНовая строка\fНовая страница 😀';
  await new WorkingDocuments(f.works).command(actor, f.scope, {
    documentId: f.document.id,
    epoch: f.document.epoch,
    expectedVersion: f.document.version,
    command: { type: 'update', nodeId: f.block, data: { type: 'dialogue' }, text },
  });
  const nodes = [
      { ...f.document.nodes.find((n) => n.id === f.block)!, data: { type: 'dialogue' }, text },
    ],
    pages = paginateScreenplay(nodes),
    lines = pages.flatMap((p) => p.lines);
  assert.ok(pages.length > 3);
  assert.equal(lines.map((l) => l.text).join(''), text);
  assert.ok(
    pages.every(
      (p) => p.lines.filter((l) => l.type !== 'page_break').length <= screenplayProfile.rows,
    ),
  );
  for (const line of lines) assert.equal(text.slice(line.from, line.to), line.text);
  assert.deepEqual(paginateScreenplay(nodes), pages);
  assert.equal(locatePage(pages, f.block, 0), 0);
  const manifest = JSON.parse(readFileSync('apps/web/public/fonts/manifest.json', 'utf8'));
  assert.equal(
    createHash('sha256')
      .update(readFileSync('apps/web/public/fonts/DroidSansMono.ttf'))
      .digest('hex'),
    manifest.sha256,
  );
  const browser = await chromium.launch({
      ...(process.env.CI ? {} : { channel: 'chrome' }),
      headless: true,
    }),
    context = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width: 1440, height: 1000 },
    });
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
      .getByRole('region', { name: 'Совместный сценарий' })
      .getByRole('button', { name: 'Collaboration', exact: true })
      .click();
    const view = page.getByRole('region', { name: 'Постраничный сценарий' });
    await view.getByRole('button', { name: 'Показать страницы' }).click();
    await expect(view.locator('.script-page')).toHaveCount(pages.length);
    await page.evaluate(() => document.fonts.ready);
    assert.ok(await page.evaluate(() => document.fonts.check('12pt VegaDroidMono', 'Маяк')));
    assert.equal(
      await view
        .locator('.script-page')
        .first()
        .evaluate((el) => Math.round(el.getBoundingClientRect().width)),
      816,
    );
    await view
      .getByRole('button', { name: 'К блоку ' + f.block + ' позиция 0', exact: true })
      .click();
    await expect(page.getByLabel('Текст ' + f.block)).toBeFocused();
    await view.scrollIntoViewIfNeeded();
    await page.screenshot({ path: 'artifacts/stage-57-pages.png' });
  } finally {
    await context.close();
    await browser.close();
  }
}
