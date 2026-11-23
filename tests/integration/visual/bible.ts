import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import {
  Assets,
  Rights,
  AssetScanner,
  DockerScanner,
  VisualBibles,
  digest,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { VisualBible } from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { aiFixture } from '../ai/fixture.js';
export async function visualFixture(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await aiFixture(pool, identity, actor),
    assets = new Assets(f.works.projects, storage),
    rights = new Rights(assets),
    bibles = new VisualBibles(rights);
  async function add(name = 'reference', assetId?: string) {
    const bytes = await readFile('tests/fixtures/studios/visual/' + name + '.png'),
      hash = digest(bytes),
      upload = await assets.create(actor, f.project.id, {
        filename: name + '.png',
        mime: 'image/png',
        hash,
        size: bytes.length,
      });
    async function* body() {
      yield bytes;
    }
    await assets.upload(actor, upload.id, body());
    await assets.finalize(actor, upload.id, hash);
    assert.equal(
      (await new AssetScanner(assets, new DockerScanner()).scan(actor, upload.id)).state,
      'clean',
    );
    const asset = await rights.addAsset(
      actor,
      upload.id,
      name,
      { source: 'synthetic fixture' },
      assetId,
    );
    return { ...asset, uploadId: upload.id, bytes, hash };
  }
  const asset = await add(),
    document: VisualBible = {
      schemaVersion: 1,
      title: 'Original bible',
      style: 'Geometric blue',
      palette: ['#19558C'],
      forbidden: ['copied identity'],
      characters: [
        { id: randomUUID(), name: 'Keeper', traits: ['blue coat'], forbidden: ['red coat'] },
      ],
      boards: [
        {
          id: randomUUID(),
          title: 'Approved references',
          refs: [
            {
              assetVersionId: asset.versionId,
              licenseVersionId: null,
              role: 'style',
              alt: 'Blue reference',
            },
          ],
        },
      ],
      canonSnapshotId: null,
    };
  const license = await rights.license(actor, asset.versionId, {
    holder: { kind: 'person', name: 'Synthetic owner' },
    territories: ['*'],
    channels: ['*'],
    ai: true,
    validFrom: '2020-01-01T00:00:00Z',
    validUntil: '2099-01-01T00:00:00Z',
    basis: 'owned',
  });
  return { ...f, assets, rights, bibles, asset, document, license, add };
}
export async function verifyVisualBible(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
  base: string,
  cookie: string,
) {
  const f = await visualFixture(pool, identity, actor, storage),
    first = await f.bibles.save(actor, f.project.id, { document: f.document, expectedVersion: 0 });
  assert.ok(first.blockers.some((b) => b.code === 'RIGHTS_UNKNOWN'));
  await assert.rejects(
    f.bibles.approve(actor, f.project.id, first.id, first.hash),
    /RIGHTS_BLOCKED/,
  );
  const document = structuredClone(f.document);
  document.boards[0]!.refs[0]!.licenseVersionId = f.license.id;
  const approved = await f.bibles.save(actor, f.project.id, {
    document,
    bibleId: first.bibleId,
    expectedVersion: 1,
  });
  await f.bibles.approve(actor, f.project.id, approved.id, approved.hash);
  assert.equal((await f.bibles.get(actor, f.project.id, approved.id)).approved, true);
  const replacement = await f.add('variant', f.asset.id);
  document.boards[0]!.refs[0]!.assetVersionId = replacement.versionId;
  document.boards[0]!.refs[0]!.licenseVersionId = null;
  const next = await f.bibles.save(actor, f.project.id, {
    document,
    bibleId: first.bibleId,
    expectedVersion: 2,
  });
  assert.equal(next.version, 3);
  assert.notEqual(next.id, approved.id);
  const old = await f.bibles.get(actor, f.project.id, approved.id);
  assert.equal(old.document.boards[0]!.refs[0]!.assetVersionId, f.asset.versionId);
  assert.equal(old.approved, true);
  assert.equal((await f.bibles.get(actor, f.project.id, next.id)).approved, false);
  assert.equal(
    digest(
      await f.assets.storage.get((await f.assets.downloadable(actor, f.asset.uploadId)).final_key!),
    ),
    f.asset.hash,
  );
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
    await page.goto(base + '/?project=' + f.project.id + '&section=visual');
    const section = page.getByRole('region', { name: 'Визуальная библия' });
    await section.getByLabel('Версия визуальной библии', { exact: true }).selectOption(approved.id);
    await expect(section.getByLabel('Описание стиля', { exact: true })).toHaveValue(
      old.document.style,
    );
    await section.getByLabel('Описание стиля', { exact: true }).fill('Unsaved style');
    await expect(
      section.getByRole('button', { name: 'Утвердить refs и стиль', exact: true }),
    ).toBeDisabled();
    await section.getByLabel('Описание стиля', { exact: true }).fill(old.document.style);
    await section
      .getByRole('button', { name: 'Показать референс Blue reference', exact: true })
      .click();
    await expect(section.getByRole('img', { name: 'Blue reference', exact: true })).toBeVisible();
    await expect
      .poll(() =>
        section
          .getByRole('img', { name: 'Blue reference', exact: true })
          .evaluate((e) => (e as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0);
    await section.getByLabel('Сравнить вариант библии', { exact: true }).selectOption(next.id);
    const comparison = section.getByRole('complementary', { name: 'Сравнение стиля' });
    await expect(comparison).toContainText('RIGHTS_UNKNOWN');
    await comparison
      .getByRole('button', { name: 'Показать референс Сравнение: Blue reference', exact: true })
      .click();
    await expect(
      comparison.getByRole('img', { name: 'Сравнение: Blue reference', exact: true }),
    ).toBeVisible();
    await expect
      .poll(() =>
        comparison
          .getByRole('img', { name: 'Сравнение: Blue reference', exact: true })
          .evaluate((e) => (e as HTMLImageElement).naturalWidth),
      )
      .toBeGreaterThan(0);
  } finally {
    await browser.close();
  }
}
