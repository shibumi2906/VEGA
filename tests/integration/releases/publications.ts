import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import { chromium, expect } from '@playwright/test';
import {
  AssetScanner,
  ComicExports,
  Comics,
  DockerScanner,
  Publications,
  VisualBibles,
  digest,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import {
  coloringTemplate,
  layoutTemplate,
  profileTemplate,
  testPrintProfile,
  type ComicDocument,
  type LayoutDocument,
} from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { ChromeStudioRenderer } from '../../../apps/worker/src/adapters/studio-export.js';
import { layoutFixture } from '../layout/model.js';

function samplePng(width: number, height: number, tone: number) {
  const png = (name: string, bytes: Buffer) => {
    const data = Buffer.concat([Buffer.from(name), bytes]);
    const head = Buffer.alloc(4),
      checksum = Buffer.alloc(4);
    head.writeUInt32BE(bytes.length);
    checksum.writeUInt32BE(crc32(data));
    return Buffer.concat([head, data, checksum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const stride = 3 * width + 1;
  const raster = Buffer.alloc(stride * height, tone);
  for (let row = 0; row < height; row++) raster[row * stride] = 0;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    png('IHDR', header),
    png('IDAT', deflateSync(raster)),
    png('IEND', Buffer.alloc(0)),
  ]);
}

export async function verifyPublications(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
  base: string,
  cookie: string,
) {
  const f = await layoutFixture(pool, identity, actor, storage);
  const project = f.project.id;
  const rights = f.service.rights;
  const bibles = new VisualBibles(rights);
  const service = new Publications(bibles);
  const comics = new Comics(bibles);
  const worker = new ComicExports(comics, new ChromeStudioRenderer());
  const root = 'artifacts/stages190-193';
  await mkdir(root, { recursive: true });
  await f.works.projects.access.create(actor, {
    principalKind: 'user',
    principalId: actor.userId,
    action: 'works.export',
    effect: 'allow',
    scope: { projectId: project },
    expiresAt: null,
  });
  async function asset(width: number, height: number, tone: number) {
    const bytes = samplePng(width, height, tone);
    const hash = digest(bytes);
    const upload = await rights.uploads.create(actor, project, {
      filename: 'synthetic.png',
      mime: 'image/png',
      hash,
      size: bytes.length,
    });
    async function* data() {
      yield bytes;
    }
    await rights.uploads.upload(actor, upload.id, data());
    await rights.uploads.finalize(actor, upload.id, hash);
    assert.equal(
      (await new AssetScanner(rights.uploads, new DockerScanner()).scan(actor, upload.id)).state,
      'clean',
    );
    const version = await rights.addAsset(actor, upload.id, 'Fixture image', {
      source: 'synthetic',
    });
    await rights.license(actor, version.versionId, {
      holder: { kind: 'person', name: 'Fixture' },
      territories: ['*'],
      channels: ['*'],
      ai: false,
      validFrom: '2020-01-01T00:00:00Z',
      validUntil: '2099-01-01T00:00:00Z',
      basis: 'owned',
    });
    return version.versionId;
  }
  async function approve(layout: LayoutDocument) {
    for (const spread of layout.spreads) spread.locked = true;
    const saved = await f.service.save(actor, project, { document: layout, expectedVersion: 0 });
    for (const spread of layout.spreads)
      await f.service.approveSpread(actor, project, saved.id, spread.id, saved.hash);
    return saved.id;
  }
  async function execute(id: string, output?: string) {
    const job = await worker.jobs.claim(actor, randomUUID(), 60000);
    assert.equal(job?.id, id);
    await worker.execute(actor, { id, workerId: job!.lease_owner!, token: job!.fencing_token });
    const artifact = await worker.get(actor, id);
    if (output) {
      assert.equal(artifact.state, 'completed', JSON.stringify(artifact.report));
      await writeFile(root + '/' + output + '.zip', Buffer.from(artifact.bytes!, 'base64'));
    } else {
      assert.equal(artifact.state, 'failed');
      assert.equal(artifact.bytes, null);
    }
    return artifact;
  }
  const print = testPrintProfile();
  const profile = async (document: ReturnType<typeof testPrintProfile>) =>
    (await service.profiles.save(actor, project, { document, expectedVersion: 0 })).id;
  const printId = await profile(print);
  const a = await asset(1900, 2600, 100);
  const b = await asset(1900, 2600, 220);
  const low = await asset(120, 150, 150);
  const book = structuredClone(f.d);
  const second = {
    id: randomUUID(),
    masterId: book.masters[0]!.id,
    frames: [
      {
        id: randomUUID(),
        kind: 'image' as const,
        x: -3,
        y: -3,
        width: 154,
        height: 216,
        z: 0,
        wrap: 'none' as const,
        objectStyleId: book.styles.object[0]!.id,
        storyId: null,
        nextFrameId: null,
        assetVersionId: a,
      },
    ],
  };
  book.spreads[0]!.pages.push(second);
  book.spreads[0]!.pages[0]!.frames[0]!.height = 120;
  book.spreads[0]!.pages[0]!.frames.push({
    ...second.frames[0]!,
    id: randomUUID(),
    x: 20,
    y: 160,
    width: 45,
    height: 25,
  });
  for (let index = 0; index < 3; index++)
    book.spreads.push({
      id: randomUUID(),
      locked: false,
      pages: Array.from({ length: 2 }, () => ({
        id: randomUUID(),
        masterId: book.masters[0]!.id,
        frames: [],
      })),
    });
  const bookId = await approve(book);
  const cover = layoutTemplate(randomUUID);
  cover.size.width = 300;
  cover.masters[0]!.footer = '';
  cover.spreads[0]!.pages[0]!.frames.push({
    ...second.frames[0]!,
    id: randomUUID(),
    x: 175,
    y: 25,
    width: 95,
    height: 95,
    objectStyleId: cover.styles.object[0]!.id,
  });
  const coverId = await approve(cover);
  await assert.rejects(
    service.create(actor, project, {
      kind: 'book',
      profileId: printId,
      sourceId: f.row.id,
      coverId,
    }),
    /PUBLICATION_LAYOUT_APPROVAL_REQUIRED/,
  );
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  let firstId: string;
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
    await page.goto(base + '/?project=' + project + '&section=layout');
    const paper = page.getByLabel('Формат книжного макета');
    await paper.selectOption('A4-block');
    await expect(page.getByLabel('Ширина страницы, мм')).toHaveValue('210');
    await paper.selectOption('A5-block');
    await expect(page.getByLabel('Ширина страницы, мм')).toHaveValue('148');
    await page.goto(base + '/?project=' + project + '&section=release');
    const panel = page.getByRole('region', { name: 'Выпуск готовой продукции' });
    await panel.getByLabel('Профиль продукции').selectOption(printId);
    await panel.getByLabel('Утверждённый макет блока').selectOption(bookId);
    await panel.getByLabel('Утверждённый макет обложки').selectOption(coverId);
    const response = page.waitForResponse(
      (r) => r.url().endsWith('/releases/publications') && r.request().method() === 'POST',
    );
    await panel
      .getByRole('button', { name: 'Утвердить выбранные версии и собрать выпуск' })
      .click();
    const result = await response;
    assert.equal(result.ok(), true, await result.text());
    firstId = (await result.json()).id;
    await expect(panel.getByRole('status')).toHaveText('В очереди');
    const first = await execute(firstId, 'book-original');
    await expect(panel.getByRole('button', { name: 'Скачать выпуск ZIP' })).toBeVisible({
      timeout: 10000,
    });
    assert.equal(
      (
        await service.create(actor, project, {
          kind: 'book',
          profileId: printId,
          sourceId: bookId,
          coverId,
        })
      ).id,
      firstId,
    );
    second.frames[0]!.assetVersionId = b;
    const replacement = await approve(book);
    const next = await service.create(actor, project, {
      kind: 'book',
      profileId: printId,
      sourceId: replacement,
      coverId,
    });
    const updated = await execute(next.id, 'book-updated');
    assert.notEqual(updated.artifactHash, first.artifactHash);
    assert.equal((await worker.get(actor, firstId)).artifactHash, first.artifactHash);
  } finally {
    await browser.close();
  }
  const a4 = testPrintProfile('A4');
  const a4Id = await profile(a4);
  const a4Book = structuredClone(book);
  a4Book.size.width = 210;
  a4Book.size.height = 297;
  Object.assign(a4Book.spreads[0]!.pages[1]!.frames[0]!, {
    width: 216,
    height: 303,
    assetVersionId: await asset(2600, 3600, 80),
  });
  const a4Cover = structuredClone(cover);
  a4Cover.size.width = 424;
  a4Cover.size.height = 297;
  const a4Job = await service.create(actor, project, {
    kind: 'book',
    profileId: a4Id,
    sourceId: await approve(a4Book),
    coverId: await approve(a4Cover),
  });
  await execute(a4Job.id, 'book-a4');

  const coloringIds = [];
  for (const [i, strokeMm] of [0.6, 0.6, 0.6, 0.01].entries()) {
    const document = coloringTemplate();
    document.widthMm = 148;
    document.heightMm = 210;
    document.objects = [
      {
        id: randomUUID(),
        path: `M 30 40 L ${90 + i * 10} 40 L 100 110 L 30 110 Z`,
        stroke: '#000000',
        fill: 'none',
        strokeMm,
        colorNumber: '',
      },
    ];
    coloringIds.push(
      (await service.coloring.coloring.save(actor, project, { document, expectedVersion: 0 })).id,
    );
  }
  const one = testPrintProfile();
  one.testPrint!.blankBacks = true;
  const oneId = await profile(one);
  await assert.rejects(
    service.create(actor, project, {
      kind: 'coloring',
      profileId: oneId,
      pageIds: [coloringIds[0]!, coloringIds[3]!],
    }),
    /LINE_TOO_THIN_PAGE_2/,
  );
  for (const [id, output] of [
    [oneId, 'coloring-one'],
    [printId, 'coloring-two'],
  ]) {
    const job = await service.create(actor, project, {
      kind: 'coloring',
      profileId: id!,
      pageIds: coloringIds.slice(0, 3),
    });
    await execute(job.id, output);
  }

  const comicPages = [1, 2, 3].map(() => ({
    id: randomUUID(),
    width: 148,
    height: 210,
    safe: 10,
    panels: [{ id: randomUUID(), x: 12, y: 12, width: 120, height: 100, order: 0, notes: '' }],
  }));
  const bible = await bibles.save(actor, project, {
    expectedVersion: 0,
    document: {
      schemaVersion: 1,
      title: 'Контрольный стиль',
      style: 'Monochrome',
      palette: ['#222222'],
      forbidden: [],
      characters: [],
      boards: [],
      canonSnapshotId: null,
    },
  });
  await bibles.approve(actor, project, bible.id, bible.hash);
  const layer = randomUUID();
  const comic: ComicDocument = {
    schemaVersion: 1,
    title: 'Comic fixture',
    direction: 'ltr',
    format: 'comic',
    series: { id: randomUUID(), title: 'Series' },
    issues: [
      {
        id: randomUUID(),
        title: 'Issue',
        chapters: [
          {
            id: randomUUID(),
            title: 'Chapter',
            pages: comicPages,
            spreads: [],
            chunks: [],
          },
        ],
      },
    ],
    imageLayers: [
      {
        id: layer,
        panelId: comicPages[0]!.panels[0]!.id,
        assetVersionId: a,
        bibleVersionId: bible.id,
        opacity: 1,
      },
    ],
    languageLayers: [
      {
        id: randomUUID(),
        language: 'ru',
        direction: 'ltr',
        adaptation: 'original',
        objects: comicPages.map((page, index) => ({
          id: randomUUID(),
          panelId: page.panels[0]!.id,
          kind: 'speech',
          text: 'Scene ' + (index + 1),
          x: 5,
          y: 5,
          width: 70,
          height: 28,
          order: 0,
          fontSize: 5,
          path: '',
        })),
      },
    ],
  };
  const comicRevision = await comics.save(actor, project, { document: comic, expectedVersion: 0 });
  await comics.approveImage(actor, project, comicRevision.id, layer);
  const digitalId = await profile({
    ...profileTemplate(),
    digitalImage: { format: 'png', widthPx: 640, heightPx: 800 },
  });
  for (const [id, output] of [
    [printId, 'comic-print'],
    [digitalId, 'comic-digital'],
  ]) {
    const job = await service.create(actor, project, {
      kind: 'comic',
      sourceId: comicRevision.id,
      languageLayerId: comic.languageLayers![0]!.id,
      profileId: id!,
    });
    await execute(job.id, output);
  }
  comic.languageLayers![0]!.objects[0]!.text = 'W '.repeat(160);
  const overflow = await comics.save(actor, project, {
    document: comic,
    comicId: comicRevision.comicId,
    expectedVersion: 1,
  });
  const overflowJob = await service
    .create(actor, project, {
      kind: 'comic',
      sourceId: overflow.id,
      languageLayerId: comic.languageLayers![0]!.id,
      profileId: digitalId,
    })
    .catch((error: unknown) => {
      assert.match(String(error), /COMIC_PREFLIGHT_BLOCKED/);
      return null;
    });
  if (overflowJob)
    assert.match(JSON.stringify((await execute(overflowJob.id)).report), /STUDIO_TEXT_OVERFLOW/);

  const jpegId = await profile({
    ...profileTemplate(),
    digitalImage: { format: 'jpeg', widthPx: 640, heightPx: 800 },
  });
  const wrongFormat = await profile({
    ...profileTemplate(),
    digitalImage: { format: 'gif' as 'png', widthPx: 640, heightPx: 800 },
  });
  await assert.rejects(
    service.create(actor, project, {
      kind: 'image',
      profileId: wrongFormat,
      sourceId: a,
    }),
    /PUBLICATION_PROFILE_INVALID/,
  );
  await assert.rejects(
    service.create(actor, project, {
      kind: 'comic',
      profileId: jpegId,
      sourceId: comicRevision.id,
      languageLayerId: null,
    }),
    /PUBLICATION_PROFILE_INCOMPATIBLE/,
  );
  const smallPrint = testPrintProfile();
  smallPrint.size = {
    ...smallPrint.size,
    trimWidthMm: 100,
    trimHeightMm: 125,
    widthMm: 106,
    heightMm: 131,
  };
  const smallId = await profile(smallPrint);
  for (const [id, output] of [
    [digitalId, 'image-digital'],
    [smallId, 'image-print'],
    [jpegId, 'image-jpeg'],
  ]) {
    const job = await service.create(actor, project, {
      kind: 'image',
      sourceId: a,
      profileId: id!,
      crop: { x: 20, y: 20, width: 1200, height: 1500 },
    });
    await execute(job.id, output);
  }
  const insufficient = await service.create(actor, project, {
    kind: 'image',
    sourceId: low,
    profileId: smallId,
  });
  assert.match(JSON.stringify((await execute(insufficient.id)).report), /PUBLICATION_RESOLUTION/);
}
