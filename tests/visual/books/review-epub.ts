import { chromium } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 950, height: 1000 } });
  await page.goto(pathToFileURL(resolve('artifacts/stage95/unpacked/EPUB/book.xhtml')).href);
  assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
  assert.equal(
    await page
      .locator('img')
      .evaluateAll((imgs) => imgs.every((i) => (i as HTMLImageElement).naturalWidth > 0)),
    true,
  );
  await page.locator('[role="doc-noteref"]').click();
  await page.locator('[role="doc-backlink"]').click();
  await page.screenshot({ path: 'artifacts/stage95/arabic-epub.png', fullPage: true });
  await page.goto(pathToFileURL(resolve('artifacts/stage95/unpacked/EPUB/nav.xhtml')).href);
  await page.locator('a').first().click();
  assert.match(page.url(), /#n-/);
} finally {
  await browser.close();
}
