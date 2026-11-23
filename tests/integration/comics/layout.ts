import { ChromeStudioRenderer } from '../../../apps/worker/src/adapters/studio-export.js';
import { writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import {
  Comics,
  ComicExports,
  Books,
  ImageEdits,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import {
  replaceLanguage,
  letteringIssues,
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
  const language = {
    id: randomUUID(),
    language: 'ar',
    direction: 'rtl' as const,
    adaptation: 'explicit-rtl' as const,
    objects: [
      {
        id: randomUUID(),
        panelId: first,
        kind: 'speech' as const,
        text: 'مرحبا',
        x: 2,
        y: 2,
        width: 70,
        height: 30,
        fontSize: 6,
        order: 0,
        path: '',
      },
    ],
  };
  const translated = replaceLanguage(doc, language);
  assert.deepEqual(translated.imageLayers, doc.imageLayers);
  assert.deepEqual(translated.issues, doc.issues);
  const textSaved = await comics.save(actor, f.project.id, {
    document: translated,
    comicId: current.comicId,
    expectedVersion: current.version,
  });
  const reopened = await comics.get(actor, f.project.id, textSaved.id);
  assert.equal(reopened.document.languageLayers![0]!.objects[0]!.text, 'مرحبا');
  assert.equal(reopened.imageLayers[0]!.approved, true);
  assert.equal(await count(), before);
  const overflow = structuredClone(translated);
  overflow.languageLayers![0]!.objects[0]!.text = 'Overflow '.repeat(300);
  assert.ok(letteringIssues(overflow).some((i) => i.code === 'TEXT_OVERFLOW'));
  const unsafe = structuredClone(language);
  unsafe.objects[0]!.path = '<script>alert(1)</script>';
  assert.throws(() => replaceLanguage(doc, unsafe), /UNSAFE/);
  current = textSaved;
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
    await page.goto(base + '/?project=' + f.project.id + '&section=comics');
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
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.export','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id],
    ),
  );
  const exports = new ComicExports(comics, new ChromeStudioRenderer());
  await mkdir('artifacts/stage103', { recursive: true });
  for (const format of ['pdf', 'png', 'web', 'editable']) {
    const job = await exports.create(actor, f.project.id, current.id, format, language.id),
      claim = await exports.jobs.claim(actor, randomUUID());
    assert.equal(claim!.id, job.id);
    await exports.execute(actor, {
      id: job.id,
      workerId: claim!.lease_owner!,
      token: claim!.fencing_token,
    });
    const result = await exports.get(actor, job.id);
    assert.equal(result.state, 'completed');
    const bytes = Buffer.from(result.bytes!, 'base64');
    assert.equal(
      bytes.subarray(0, format === 'pdf' ? 4 : 2).toString(),
      format === 'pdf' ? '%PDF' : 'PK',
    );
    await writeFile(
      'artifacts/stage103/comic.' + (format === 'pdf' ? 'pdf' : format + '.zip'),
      bytes,
    );
    const noText = await exports.create(actor, f.project.id, current.id, format, null);
    assert.equal(noText.artworkHash, job.artworkHash);
    await new (await import('../../../packages/application/dist/index.js')).JobRecovery(
      exports.jobs,
    ).cancel(actor, noText.id);
  }
  const verticalExport = await exports.create(actor, f.project.id, vertical.id, 'web', null),
    verticalClaim = await exports.jobs.claim(actor, randomUUID());
  assert.equal(verticalClaim!.id, verticalExport.id);
  await exports.execute(actor, {
    id: verticalExport.id,
    workerId: verticalClaim!.lease_owner!,
    token: verticalClaim!.fencing_token,
  });
  const verticalArtifact = await exports.get(actor, verticalExport.id);
  await writeFile(
    'artifacts/stage103/manhwa.web.zip',
    Buffer.from(verticalArtifact.bytes!, 'base64'),
  );
  const renderer = new ChromeStudioRenderer();
  const bad = (await comics.get(actor, f.project.id, current.id)).document;
  bad.languageLayers![0]!.objects[0]!.text = '😀';
  const badRow = await comics.save(actor, f.project.id, { document: bad, expectedVersion: 0 });
  await comics.approveImage(actor, f.project.id, badRow.id, layerId);
  const badJob = await exports.create(actor, f.project.id, badRow.id, 'pdf', language.id),
    badClaim = await exports.jobs.claim(actor, randomUUID());
  await assert.rejects(
    exports.execute(actor, {
      id: badJob.id,
      workerId: badClaim!.lease_owner!,
      token: badClaim!.fencing_token,
    }),
    /GLYPH_MISSING/,
  );
  await new (await import('../../../packages/application/dist/index.js')).JobRecovery(
    exports.jobs,
  ).fail(
    actor,
    { id: badJob.id, workerId: badClaim!.lease_owner!, token: badClaim!.fencing_token },
    'schema',
  );
  assert.ok(renderer);
  const chinese = structuredClone((await comics.get(actor, f.project.id, current.id)).document);
  chinese.languageLayers![0]!.language = 'zh-Hans';
  chinese.languageLayers![0]!.direction = 'ltr';
  chinese.languageLayers![0]!.adaptation = 'original';
  for (const object of chinese.languageLayers![0]!.objects) object.text = '你好';
  const cjk = await comics.save(actor, f.project.id, { document: chinese, expectedVersion: 0 });
  await comics.approveImage(actor, f.project.id, cjk.id, layerId);
  const cjkJob = await exports.create(
      actor,
      f.project.id,
      cjk.id,
      'pdf',
      chinese.languageLayers![0]!.id,
    ),
    cjkClaim = await exports.jobs.claim(actor, randomUUID());
  await exports.execute(actor, {
    id: cjkJob.id,
    workerId: cjkClaim!.lease_owner!,
    token: cjkClaim!.fencing_token,
  });
  const cjkArtifact = await exports.get(actor, cjkJob.id);
  assert.ok(cjkArtifact.bytes);
  assert.deepEqual(chinese.imageLayers, doc.imageLayers);
  assert.equal(await count(), before);
  await writeFile(
    'artifacts/stage126/comic-zh-Hans.pdf',
    Buffer.from(cjkArtifact.bytes!, 'base64'),
  );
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
