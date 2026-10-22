import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import {
  Comics,
  Books,
  ImageEdits,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import {
  comicContainers,
  comicReadingOrder,
  type ComicDocument,
} from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { visualFixture } from '../visual/bible.js';
export async function verifyComics(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
  base: string,
  cookie: string,
) {
  const f = await visualFixture(pool, identity, actor, storage),
    comics = new Comics(f.bibles);
  f.document.boards[0]!.refs[0]!.licenseVersionId = f.license.id;
  const bible = await f.bibles.save(actor, f.project.id, {
    document: f.document,
    expectedVersion: 0,
  });
  await f.bibles.approve(actor, f.project.id, bible.id, bible.hash);
  const first = randomUUID(),
    neighbor = randomUUID(),
    page1 = randomUUID(),
    page2 = randomUUID(),
    layerId = randomUUID();
  const doc: ComicDocument = {
    schemaVersion: 1,
    title: 'Comic layout',
    format: 'comic',
    direction: 'ltr',
    series: { id: randomUUID(), title: 'Series' },
    issues: [
      {
        id: randomUUID(),
        title: 'Issue',
        chapters: [
          {
            id: randomUUID(),
            title: 'Chapter',
            pages: [
              {
                id: page1,
                width: 210,
                height: 297,
                safe: 10,
                panels: [
                  { id: first, x: 10, y: 10, width: 90, height: 120, order: 0, notes: '' },
                  { id: neighbor, x: 110, y: 10, width: 90, height: 120, order: 1, notes: '' },
                ],
              },
              { id: page2, width: 210, height: 297, safe: 10, panels: [] },
            ],
            chunks: [],
            spreads: [{ id: randomUUID(), pageIds: [page1, page2] }],
          },
        ],
      },
    ],
    imageLayers: [
      {
        id: layerId,
        panelId: neighbor,
        assetVersionId: f.asset.versionId,
        bibleVersionId: bible.id,
        opacity: 1,
      },
    ],
  };
  let current = await comics.save(actor, f.project.id, { document: doc, expectedVersion: 0 });
  await comics.approveImage(actor, f.project.id, current.id, layerId);
  const count = async () =>
      Number(
        (
          await f.works.projects.run(actor, (c) =>
            c.query('SELECT count(*) n FROM asset_versions WHERE project_id=$1', [f.project.id]),
          )
        ).rows[0].n,
      ),
    before = await count();
  const original = current;
  current = await comics.command(actor, f.project.id, current.id, {
    expectedVersion: current.version,
    command: { type: 'resize', panelId: first, x: 12, y: 12, width: 85, height: 110 },
  });
  current = await comics.command(actor, f.project.id, current.id, {
    expectedVersion: current.version,
    command: { type: 'reorder', containerId: page1, panelIds: [neighbor, first] },
  });
  const splitId = randomUUID();
  current = await comics.command(actor, f.project.id, current.id, {
    expectedVersion: current.version,
    command: { type: 'split', panelId: first, axis: 'y', ratio: 0.5, newPanelId: splitId },
  });
  assert.ok(
    comicContainers((await comics.get(actor, f.project.id, current.id)).document)[0]!.panels.some(
      (p) => p.id === first,
    ),
  );
  current = await comics.command(actor, f.project.id, current.id, {
    expectedVersion: current.version,
    command: { type: 'merge', targetId: first, sourceId: splitId },
  });
  current = await comics.command(actor, f.project.id, current.id, {
    expectedVersion: current.version,
    command: { type: 'grid', containerId: page1, rows: 1, columns: 2, gap: 5, newPanelIds: [] },
  });
  const saved = await comics.get(actor, f.project.id, current.id);
  assert.equal(saved.imageLayers[0]!.approved, true);
  assert.deepEqual(saved.document.imageLayers, doc.imageLayers);
  assert.equal(await count(), before);
  assert.equal((await comics.get(actor, f.project.id, original.id)).canonical_hash, original.hash);
  await assert.rejects(
    comics.command(actor, f.project.id, original.id, {
      expectedVersion: original.version,
      command: { type: 'resize', panelId: first, x: 0, y: 0, width: 20, height: 20 },
    }),
    /VERSION_CONFLICT/,
  );
  const strip = structuredClone(doc);
  strip.title = 'Vertical chunks';
  strip.format = 'manhwa';
  strip.direction = 'vertical';
  strip.imageLayers = [];
  const chapter = strip.issues[0]!.chapters[0]!;
  chapter.pages = [];
  chapter.spreads = [];
  chapter.chunks = [0, 1].map((i) => ({
    id: randomUUID(),
    width: 800,
    height: 1200 + i * 400,
    safe: 30,
    gapAfter: 80,
    panels: [{ id: randomUUID(), x: 30, y: 30, width: 740, height: 1100, order: 0, notes: '' }],
  }));
  const vertical = await comics.save(actor, f.project.id, { document: strip, expectedVersion: 0 });
  assert.equal(comicReadingOrder(strip).length, 2);
  assert.deepEqual(
    comicReadingOrder((await comics.get(actor, f.project.id, vertical.id)).document).map(
      (p) => p.containerId,
    ),
    chapter.chunks.map((c) => c.id),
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
    const section = page.getByRole('region', { name: 'Страницы комикса' });
    await section.getByLabel('Версия компоновки', { exact: true }).selectOption(current.id);
    await section.getByRole('button', { name: 'Панель ' + first, exact: true }).click();
    await section.getByLabel('Panel width', { exact: true }).fill('80');
    await section.getByRole('button', { name: 'Resize панели', exact: true }).click();
    await expect(section.getByRole('status')).toContainText('Компоновка сохранена');
    await expect(
      section.getByRole('button', { name: 'Панель ' + first, exact: true }),
    ).toBeVisible();
    await section.getByLabel('Версия компоновки', { exact: true }).selectOption(vertical.id);
    await expect(section.getByText('Вертикальная лента из chunks', { exact: false })).toBeVisible();
    await expect(section.getByRole('article')).toHaveCount(2);
    await mkdir('artifacts/stage100', { recursive: true });
    await section.screenshot({ path: 'artifacts/stage100/vertical-chunks.png' });
  } finally {
    await browser.close();
  }
  assert.equal(await count(), before);
  await f.works.projects.lifecycle(actor, f.project.id, 'archive', 1);
  await assert.rejects(
    comics.save(actor, f.project.id, { document: doc, expectedVersion: 0 }),
    /PROJECT_NOT_ACTIVE/,
  );
  await assert.rejects(
    f.bibles.save(actor, f.project.id, { document: f.document, expectedVersion: 0 }),
    /PROJECT_NOT_ACTIVE/,
  );
  await assert.rejects(
    new ImageEdits(f.rights).save(actor, f.project.id, {
      key: randomUUID(),
      sourceVersionId: f.asset.versionId,
      spec: { schemaVersion: 1, ppi: 300, operations: [] },
    }),
    /PROJECT_NOT_ACTIVE/,
  );
  await assert.rejects(
    new Books(f.works).create(actor, f.project.id, 'Archived book', {
      language: 'en',
      style: 'Prose',
      pov: 'first',
      tense: 'past',
      font: 'DroidSansMono',
      fontSize: 12,
    }),
    /PROJECT_NOT_ACTIVE/,
  );
}
