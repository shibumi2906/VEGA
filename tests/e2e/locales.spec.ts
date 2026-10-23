import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { LanguageRenderer } from '../../packages/platform/dist/index.js';
import { editionLocales } from '../../packages/domain/dist/index.js';
import { metadataLabels } from '../../packages/i18n/src/metadata.js';
import { russianCatalog, pseudoLocalize } from '../../packages/i18n/src/index.js';
import { tokenMail, noticeMail } from '../../packages/i18n/src/mail.js';
import type { Actor, IdentityService } from '../../packages/application/dist/index.js';
import type { Pool } from '../../packages/persistence/src/index.js';
import { bookFixture } from '../integration/books/model.js';
import { languageSamples } from '../visual/languages/preflight.js';
export async function verifyLocales(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  base: string,
  cookie: string,
) {
  assert.deepEqual(Object.keys(metadataLabels), [...editionLocales]);
  assert.ok(Object.keys(russianCatalog).length > 990);
  for (const text of Object.values(russianCatalog)) assert.ok(text.trim());
  for (const purpose of ['bootstrap', 'invite', 'reset', 'email_change']) {
    const m = tokenMail(purpose, 'https://vega.test/account/' + purpose + '#token=synthetic');
    assert.match(m.subject, /[А-Яа-я]/);
    assert.match(m.text, /#token=synthetic/);
  }
  for (const m of Object.values(noticeMail)) {
    assert.match(m.subject, /[А-Яа-я]/);
    assert.match(m.text, /[А-Яа-я]/);
  }
  const renderer = new LanguageRenderer(),
    results = [];
  await mkdir('artifacts/stage127', { recursive: true });
  for (const locale of editionLocales) {
    const labels = metadataLabels[locale],
      text = Object.values(labels).join(' · ') + '\n' + languageSamples[locale]!,
      result = await renderer.render({ locale, text, widthMm: 100, heightMm: 120, fontSizePt: 12 });
    assert.deepEqual(result.issues, [], locale);
    assert.ok(result.pdf);
    await writeFile(`artifacts/stage127/${locale}.pdf`, result.pdf);
    results.push({ locale, glyphs: 'PASS', overflow: 'PASS', nativeReview: 'NOT_RUN' });
  }
  await writeFile('artifacts/stage127/languages.json', JSON.stringify(results, null, 2) + '\n');
  const f = await bookFixture(pool, identity, actor),
    browser = await chromium.launch({ channel: 'chrome', headless: true });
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
    await page.setViewportSize({ width: 860, height: 1000 });
    await page.goto(base + `/?project=${f.project.id}&pseudoLocale=1`);
    const section = page.getByTestId('localization-editor');
    await expect(section).toBeVisible();
    await expect(section.getByRole('heading', { level: 2 })).toHaveText(
      pseudoLocalize('Языковые редакции'),
    );
    for (const width of [860, 400]) {
      await page.setViewportSize({ width, height: 1000 });
      const box = await section.evaluate((el) => ({
        client: el.clientWidth,
        scroll: el.scrollWidth,
      }));
      assert.ok(box.scroll <= box.client + 1, JSON.stringify({ width, ...box }));
      await section.screenshot({ path: `artifacts/stage127/pseudo-${width}.png` });
    }
  } finally {
    await browser.close();
  }
}
