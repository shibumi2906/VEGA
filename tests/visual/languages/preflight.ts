import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import {
  LanguageLayouts,
  Localization,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { LanguageRenderer } from '../../../packages/platform/dist/index.js';
import { localizedTextHash } from '../../../packages/domain/dist/index.js';
import { chromium } from '@playwright/test';
import { languageHtml } from '../../../packages/rendering/dist/localization/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { bookFixture } from '../../integration/books/model.js';
export const languageSamples: Record<string, string> = {
  en: 'A keeper opens the door.',
  de: 'Die Hüterin öffnet die Tür.',
  fr: 'La gardienne ouvre la porte.',
  es: 'La guardiana abre la puerta.',
  'pt-BR': 'A guardiã abre a porta.',
  tr: 'Koruyucu kapıyı açar.',
  id: 'Penjaga membuka pintu.',
  ar: 'تفتح الحارسة الباب. 123 https://example.org/a?q=42',
  'zh-Hans': '守护者打开门。',
  ja: '守り手が扉を開きます。',
  th: 'ผู้พิทักษ์เปิดประตู',
  vi: 'Người bảo vệ mở cửa.',
  ko: '수호자가 문을 엽니다.',
  hi: 'रक्षक दरवाज़ा खोलता है।',
  it: 'La custode apre la porta.',
  ru: 'Хранитель открывает дверь.',
  sw: 'Mlinzi anafungua mlango.',
  ha: 'Mai gadi ya buɗe ƙofa.',
  am: 'ጠባቂው በሩን ይከፍታል።',
};
export async function verifyLanguagePreflight(pool: Pool, identity: IdentityService, actor: Actor) {
  const renderer = new LanguageRenderer(),
    profile = { widthMm: 100, heightMm: 100, fontSizePt: 12 };
  await mkdir('artifacts/stage126', { recursive: true });
  for (const locale of ['ar', 'zh-Hans', 'ja', 'ko', 'th', 'hi', 'am']) {
    const out = await renderer.render({ locale, text: languageSamples[locale]!, ...profile });
    assert.deepEqual(out.issues, [], locale);
    assert.ok(out.pdf);
    await writeFile(`artifacts/stage126/${locale}.pdf`, out.pdf);
  }
  const missing = await renderer.render({
    locale: 'en',
    text: 'Missing ' + String.fromCodePoint(0x10ffff),
    ...profile,
  });
  assert.match(missing.issues[0]!, /MISSING_GLYPH/);
  assert.equal(missing.pdf, null);
  const overflow = await renderer.render({
    locale: 'th',
    text: languageSamples.th!.repeat(100),
    ...profile,
    heightMm: 10,
  });
  assert.deepEqual(overflow.issues, ['TEXT_OVERFLOW']);
  assert.equal(overflow.pdf, null);
  const f = await bookFixture(pool, identity, actor),
    loc = new Localization(f.works),
    layouts = new LanguageLayouts(loc),
    s = await loc.source(actor, f.scope, f.paragraph, 'en'),
    t = await loc.target(actor, f.project.id, s.id, {
      locale: 'ar',
      text: languageSamples.ar!,
      expectedVersion: 0,
    });
  await loc.approve(actor, f.project.id, s.id, t.id, 'text', localizedTextHash(t.text));
  await assert.rejects(
    loc.approve(actor, f.project.id, s.id, t.id, 'layout', localizedTextHash(t.text)),
    /LAYOUT_PROOF_REQUIRED/,
  );
  const proof = await layouts.check(actor, f.project.id, s.id, t.id, profile);
  assert.equal(proof.ready, true);
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.export','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id],
    ),
  );
  assert.ok((await layouts.get(actor, f.project.id, s.id, proof.id)).pdf);
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,work_id,created_by) VALUES($1,$2,'user',$3,'works.export','deny',$4,$5,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id, f.scope.workId],
    ),
  );
  await assert.rejects(layouts.get(actor, f.project.id, s.id, proof.id), /ACCESS_DENIED/);
  await loc.approve(actor, f.project.id, s.id, t.id, 'layout', localizedTextHash(t.text), proof.id);
  const changed = await loc.target(actor, f.project.id, s.id, {
    locale: 'ar',
    text: languageSamples.ar! + ' 5',
    expectedVersion: 1,
  });
  await loc.approve(actor, f.project.id, s.id, changed.id, 'text', localizedTextHash(changed.text));
  await assert.rejects(
    loc.approve(
      actor,
      f.project.id,
      s.id,
      changed.id,
      'layout',
      localizedTextHash(changed.text),
      proof.id,
    ),
    /LAYOUT_PROOF_REQUIRED/,
  );
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(
      languageHtml({ locale: 'ar', text: languageSamples.ar!, ...profile }) +
        '<textarea aria-label="paste"></textarea>',
    );
    await page.locator('#language-frame').selectText();
    await page.keyboard.press('Control+c');
    await page.getByLabel('paste').focus();
    await page.keyboard.press('Control+v');
    assert.equal(await page.getByLabel('paste').inputValue(), languageSamples.ar);
  } finally {
    await browser.close();
  }
}
