import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import {
  ProductionProfiles,
  type Actor,
  type IdentityService,
} from '../../packages/application/dist/index.js';
import {
  profileTemplate,
  testPrintProfile,
  productionProfileIssues,
  canonicalJson,
} from '../../packages/domain/dist/index.js';
import type { Pool } from '../../packages/persistence/src/index.js';
import type { S3Storage } from '../../packages/platform/src/index.js';
import { layoutFixture } from '../integration/layout/model.js';
export async function verifyProductionProfiles(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
  base: string,
  cookie: string,
) {
  const f = await layoutFixture(pool, identity, actor, storage),
    service = new ProductionProfiles(f.service.rights),
    profile = profileTemplate(),
    first = await service.save(actor, f.project.id, { document: profile, expectedVersion: 0 }),
    old = await service.get(actor, f.project.id, first.id),
    manifest = {
      profileRevisionId: old.id,
      profileHash: old.canonical_hash,
      profile: old.document,
    },
    before = canonicalJson(manifest);
  assert.equal(first.configurationReady, true);
  assert.equal(first.printReady, false);
  const print = profileTemplate();
  print.kind = 'print';
  const checks = productionProfileIssues(print);
  for (const key of [
    'pdfX',
    'icc.name',
    'icc.sha256',
    'outputIntent',
    'maxInkPercent',
    'printer.name',
    'printer.specificationVersion',
    'printer.evidenceAssetVersionId',
  ])
    assert.ok(checks.issues.includes(key), key);
  assert.equal(checks.configurationReady, false);
  assert.equal(checks.printReady, false);
  const synthetic = testPrintProfile();
  assert.equal(productionProfileIssues(synthetic).configurationReady, true);
  assert.equal(productionProfileIssues(synthetic).printReady, false);
  const testSaved = await service.save(actor, f.project.id, {
    document: synthetic,
    expectedVersion: 0,
  });
  const changed = structuredClone(synthetic);
  changed.size.bleedMm = 2;
  changed.ppi = 299;
  changed.colorSpace = 'CMYK';
  changed.pdfX = 'PDF/X-4:2010';
  const testEdited = await service.save(actor, f.project.id, {
    document: changed,
    profileId: testSaved.profileId,
    expectedVersion: 1,
  });
  assert.equal(testEdited.version, 2);
  for (const code of [
    'TEST_PRINT_BLEED_GEOMETRY',
    'PRINT_PPI_BELOW_300',
    'TEST_PRINT_REQUIREMENT_UNSUPPORTED',
  ])
    assert.ok(testEdited.issues.includes(code), code);
  assert.deepEqual((await service.get(actor, f.project.id, testSaved.id)).document, synthetic);
  const digital = {
    ...profileTemplate(),
    digitalImage: { format: 'png' as const, widthPx: 1600, heightPx: 2000 },
  };
  assert.equal(productionProfileIssues(digital).configurationReady, true);
  digital.digitalImage.heightPx = 1.5;
  assert.ok(productionProfileIssues(digital).issues.includes('digitalImage.heightPx'));
  const media = profileTemplate();
  media.kind = 'media';
  media.media.enabled = true;
  assert.ok(productionProfileIssues(media).issues.includes('media.fpsNum'));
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
    await page.goto(base + '/?section=release&project=' + f.project.id);
    const section = page.getByTestId('production-profiles');
    await section.getByLabel('Открыть профиль выпуска', { exact: true }).selectOption(first.id);
    await section.getByLabel('Назначение профиля', { exact: true }).selectOption('print');
    await section
      .getByLabel('Название профиля', { exact: true })
      .fill('Профиль типографии — требования не предоставлены');
    await section.getByLabel('Разрешение, PPI', { exact: true }).fill('300');
    await expect(section.getByLabel('Готовность профиля')).toContainText('выпуск заблокирован');
    await section.getByRole('button', { name: 'Сохранить версию профиля', exact: true }).click();
    await expect(section.getByRole('status')).toHaveText('Версия профиля сохранена');
    const latest = (await service.list(actor, f.project.id)).items[0]!;
    assert.equal(latest.version, 2);
    assert.equal(latest.configurationReady, false);
    assert.equal(
      (await service.get(actor, f.project.id, first.id)).canonical_hash,
      old.canonical_hash,
    );
    assert.equal(canonicalJson(manifest), before);
    await assert.rejects(
      service.save(actor, f.project.id, {
        document: profile,
        profileId: old.profile_id,
        expectedVersion: 1,
      }),
      /VERSION_CONFLICT/,
    );
    await mkdir('artifacts/stage131', { recursive: true });
    await section.screenshot({ path: 'artifacts/stage131/profiles.png' });
    await writeFile('artifacts/stage131/manifest.json', before);
  } finally {
    await browser.close();
  }
}
