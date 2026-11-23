import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import {
  Products,
  Assets,
  Rights,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import {
  productTemplate,
  productIssues,
  toMillimetres,
  fromMillimetres,
} from '../../../packages/domain/dist/index.js';
import { chromium, expect } from '@playwright/test';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { aiFixture } from '../ai/fixture.js';
export async function verifyProducts(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
  base: string,
  cookie: string,
) {
  const f = await aiFixture(pool, identity, actor),
    service = new Products(new Rights(new Assets(f.works.projects, storage)));
  const mug = productTemplate('mug'),
    poster = productTemplate('poster');
  assert.equal(toMillimetres(1, 'in'), 25.4);
  assert.equal(fromMillimetres(25.4, 'in'), 1);
  const one = await service.save(actor, f.project.id, { document: mug, expectedVersion: 0 }),
    two = await service.save(actor, f.project.id, { document: poster, expectedVersion: 0 });
  assert.notEqual(mug.widthMm, poster.widthMm);
  assert.equal((await service.get(actor, f.project.id, one.id)).document.widthMm, 220);
  poster.objects.push({
    id: randomUUID(),
    kind: 'path',
    x: 0,
    y: 0,
    width: 70,
    height: 50,
    path: 'M0 0 L70 0 L70 50 L0 50 Z',
    text: '',
    font: 'DroidSansMono',
    fontSizeMm: 5,
    fill: '#19558c',
    stroke: '#000000',
    strokeMm: 0.5,
    assetVersionId: null,
    alt: '',
  });
  assert.ok(productIssues(poster).some((i) => i.code === 'OUTSIDE_PRINT_AREA'));
  const changed = await service.save(actor, f.project.id, {
    document: poster,
    documentId: two.documentId,
    expectedVersion: two.version,
  });
  assert.equal(changed.version, 2);
  assert.equal((await service.get(actor, f.project.id, two.id)).document.objects.length, 0);
  const mockup = await service.preview(actor, f.project.id, changed.id);
  assert.equal(mockup.artifactType, 'mockup');
  assert.equal(mockup.productionEligible, false);
  assert.match(mockup.svg, /NOT FOR PRODUCTION/);
  await mkdir('artifacts/stage107', { recursive: true });
  await writeFile('artifacts/stage107/mockup.svg', mockup.svg);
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
    await page.goto(base + '/?project=' + f.project.id + '&section=products');
    const region = page.getByRole('region', { name: 'Производственные макеты', exact: true });
    await region.getByLabel('Версия макета', { exact: true }).selectOption(changed.id);
    await expect(region.getByLabel('Проверка print area')).toContainText('OUTSIDE_PRINT_AREA');
    await region.getByLabel('Единицы', { exact: true }).selectOption('in');
    await region.getByLabel('Название макета', { exact: true }).fill('Poster in inches');
    await region.getByRole('button', { name: 'Сохранить макет', exact: true }).click();
    await expect(region.getByRole('status')).toContainText('v3');
    await expect(region.getByLabel('Единицы', { exact: true })).toHaveValue('in');
    await region.screenshot({ path: 'artifacts/stage107/editor.png' });
  } finally {
    await browser.close();
  }
}
