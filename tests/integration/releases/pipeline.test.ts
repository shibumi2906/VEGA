import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import { layoutTemplate, profileTemplate } from '../../../packages/domain/dist/index.js';
import { LayoutRenderer } from '../../../packages/platform/dist/index.js';
import {
  ReleasePipeline,
  ContainerPrintAdapter,
  IndependentPdfInspector,
} from '../../../packages/application/dist/index.js';

test('132.1: real Chrome bytes independently inspected; print fails closed without full validator', async () => {
  assert.throws(
    () => new ContainerPrintAdapter('builder:latest', 'validator:latest', ['PDF/X-4:2010']),
    /CONFIGURATION/,
  );
  assert.throws(
    () =>
      new ContainerPrintAdapter(
        'builder@sha256:' + 'a'.repeat(64),
        'validator@sha256:' + 'a'.repeat(64),
        ['PDF/X-4:2010'],
      ),
    /CONFIGURATION/,
  );
  const document = layoutTemplate(randomUUID),
    renderer = new LayoutRenderer(),
    inspector = new IndependentPdfInspector(),
    pipeline = new ReleasePipeline(inspector),
    profile = profileTemplate();
  const story = randomUUID(),
    block = randomUUID();
  document.stories = [{ id: story, blocks: [] }];
  document.spreads[0]!.pages[0]!.frames = [
    {
      id: randomUUID(),
      kind: 'text',
      x: 10,
      y: 20,
      width: 125,
      height: 150,
      z: 0,
      wrap: 'none',
      objectStyleId: document.styles.object[0]!.id,
      storyId: story,
      nextFrameId: null,
      assetVersionId: null,
    },
  ];
  // Complete renderer content fixture, unrelated to primary project data.
  document.stories[0]!.blocks = [
    {
      id: block,
      role: 'paragraph',
      paragraphStyleId: document.styles.paragraph[0]!.id,
      translationTargetId: null,
      source: {
        kind: 'revision',
        projectId: randomUUID(),
        workId: randomUUID(),
        branchId: randomUUID(),
        revisionId: randomUUID(),
        nodeId: randomUUID(),
      },
    },
  ];
  const rendered = await renderer.render({
    document,
    content: {
      [block]: {
        text: 'VEGA: проверка конечного PDF. Teste pt-BR. 中文 zh-Hans.',
        role: 'paragraph',
        styleId: document.styles.paragraph[0]!.id,
        sourceHash: '0'.repeat(64),
      },
    },
    images: {},
  });
  assert.ok(rendered.pdf, JSON.stringify(rendered.manifest));
  const digital = await pipeline.build(rendered.pdf, profile);
  assert.equal(digital.ready, true, JSON.stringify(digital.issues));
  assert.equal(digital.printValidated, false);
  assert.equal(digital.inspection.conformance, 'structural-only');
  assert.equal(digital.inspection.pages, 1);
  const wrong = structuredClone(profile);
  wrong.size.widthMm = 200;
  assert.ok(
    (await pipeline.build(rendered.pdf, wrong)).issues.some((i) => i.code === 'PDF_SIZE_MISMATCH'),
  );
  const print = structuredClone(profile);
  print.kind = 'print';
  const rejected = await pipeline.build(rendered.pdf, print, Buffer.alloc(128));
  assert.equal(rejected.ready, false);
  assert.ok(rejected.issues.some((i) => i.code === 'PDFX_ADAPTER_UNAVAILABLE'));
  assert.ok(rejected.issues.some((i) => i.code === 'ICC_BYTES_INVALID'));
  assert.equal(rejected.printValidated, false);
  await assert.rejects(pipeline.build(Buffer.from('broken PDF'), profile), /INSPECTION_FAILED/);
  const mismatched = new ReleasePipeline({
    inspect: async () => ({ ...digital.inspection, artifactHash: '0'.repeat(64) }),
  });
  await assert.rejects(mismatched.build(rendered.pdf, profile), /INSPECTION_HASH_MISMATCH/);
  await mkdir('artifacts/stage132', { recursive: true });
  await writeFile('artifacts/stage132/universal-digital.pdf', rendered.pdf);
  await writeFile(
    'artifacts/stage132/universal-proof.json',
    JSON.stringify(
      { digital: { ...digital, bytes: undefined }, rejected: { ...rejected, bytes: undefined } },
      null,
      2,
    ),
  );
});
