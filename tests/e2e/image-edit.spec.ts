import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import {
  ImageEdits,
  type Actor,
  type IdentityService,
} from '../../packages/application/dist/index.js';
import type { ImageEditSpec } from '../../packages/domain/dist/index.js';
import type { Pool } from '../../packages/persistence/src/index.js';
import type { S3Storage } from '../../packages/platform/src/index.js';
import { visualFixture } from '../integration/visual/bible.js';
export async function verifyImageEdits(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
  base: string,
  cookie: string,
) {
  const f = await visualFixture(pool, identity, actor, storage),
    edits = new ImageEdits(f.rights),
    layer = await f.add('variant');
  const spec: ImageEditSpec = {
    schemaVersion: 1,
    ppi: 300,
    operations: [
      { type: 'crop', x: 2, y: 2, width: 24, height: 24 },
      { type: 'scale', width: 48, height: 48 },
      { type: 'mask', x: 10, y: 10, radius: 6, value: 0 },
      { type: 'brush', x: 24, y: 24, radius: 5, color: '#E06040' },
      { type: 'layer', assetVersionId: layer.versionId, x: 0, y: 0, opacity: 0.25 },
      { type: 'color', brightness: 0.1, saturation: 0.8 },
    ],
  };
  const input = { key: randomUUID(), sourceVersionId: f.asset.versionId, spec },
    saved = await edits.save(actor, f.project.id, input),
    reopened = await edits.get(actor, f.project.id, saved.id);
  assert.deepEqual(reopened.spec, spec);
  assert.equal(reopened.mask, saved.mask);
  assert.equal(reopened.width, 48);
  assert.equal(reopened.ppi, 300);
  assert.equal(reopened.widthMm, (48 * 25.4) / 300);
  assert.deepEqual(await edits.save(actor, f.project.id, input), saved);
  const before = await f.assets.storage.get(
    (await f.assets.downloadable(actor, f.asset.uploadId)).final_key!,
  );
  assert.deepEqual(before, f.asset.bytes);
  const undo = await edits.save(actor, f.project.id, {
    ...input,
    key: randomUUID(),
    spec: { ...spec, operations: spec.operations.slice(0, -1) },
  });
  assert.notEqual(undo.resultVersionId, saved.resultVersionId);
  assert.deepEqual(
    await f.assets.storage.get((await f.assets.downloadable(actor, layer.uploadId)).final_key!),
    layer.bytes,
  );
  assert.throws(
    () =>
      edits.save(actor, f.project.id, {
        ...input,
        spec: { ...spec, operations: [{ type: 'scale', width: 0, height: 999999 }] },
      }),
    /SIZE_INVALID/,
  );
  await assert.rejects(
    edits.runner
      .run({
        operation: 'edit_image',
        bytes: Buffer.from('<svg onload="alert(1)"/>').toString('base64'),
        spec,
        layers: {},
      })
      .then((r) => {
        if (!r.bytes) throw new Error('SVG_REJECTED');
      }),
    /SVG_REJECTED/,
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
    await page.goto(base + '/?project=' + f.project.id);
    const section = page.getByRole('region', { name: 'Редактор изображений' });
    await section.getByLabel('Открыть edit ID', { exact: true }).fill(saved.id);
    await section
      .getByRole('button', { name: 'Открыть сохранённые операции', exact: true })
      .click();
    await expect(section.getByText('48×48;', { exact: false })).toBeVisible();
    await expect(section.getByRole('img', { name: 'Сохранённая маска' })).toBeVisible();
    await section.getByRole('button', { name: 'Undo изображения', exact: true }).click();
    await expect(section.locator('ol li')).toHaveCount(5);
    await section
      .getByRole('button', { name: 'Сохранить новую версию изображения', exact: true })
      .click();
    await expect(section.getByRole('status')).toContainText('новая версия');
    await mkdir('artifacts/stage98', { recursive: true });
    await section.screenshot({ path: 'artifacts/stage98/image-editor.png' });
  } finally {
    await browser.close();
  }
}
