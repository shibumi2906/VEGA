import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import {
  DockerImportParser,
  DockerScanner,
  Imports,
  Works,
  validateImport,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { jobFixture } from '../../recovery/jobs/leases.js';
export async function verifyOcrImport(pool: Pool, identity: IdentityService, actor: Actor) {
  const bytes = await readFile('tests/fixtures/import/ocr/scanned.pdf'),
    parser = new DockerImportParser(),
    parsed = await parser.parse('pdf', bytes, 'utf-8');
  validateImport(parsed);
  assert.ok(parsed.parserVersion.includes('ocr'));
  assert.ok(parsed.sourceText.length > 20);
  assert.ok(parsed.unsupported.includes('ocr-not-exact-text-import'));
  assert.ok(parsed.issues.some((i) => i.code === 'OCR_REQUIRES_MANUAL_REVIEW' && i.required));
  assert.ok(
    parsed.blocks.every(
      (b) =>
        b.confidence < 0.85 &&
        b.source.page === 1 &&
        b.source.bbox?.length === 4 &&
        b.extensions.modelSha256,
    ),
  );
  const expected = (await readFile('tests/fixtures/import/ocr/expected.txt', 'utf-8')).trim(),
    actual = parsed.sourceText.trim();
  const row = Array.from({ length: actual.length + 1 }, (_, i) => i);
  for (let i = 1; i <= expected.length; i++) {
    let previous = row[0]!;
    row[0] = i;
    for (let j = 1; j <= actual.length; j++) {
      const old = row[j]!;
      row[j] = Math.min(
        row[j]! + 1,
        row[j - 1]! + 1,
        previous + (expected[i - 1] === actual[j - 1] ? 0 : 1),
      );
      previous = old;
    }
  }
  const cer = row[actual.length]! / expected.length;
  assert.ok(cer <= 0.25, `OCR corpus CER ${cer}`);
  await writeFile(
    'reviews/implementation/69.checks.json',
    JSON.stringify(
      {
        date: new Date().toISOString(),
        corpus: 'one-page synthetic raster PDF',
        characters: expected.length,
        characterErrorRate: cer,
        threshold: 0.25,
        blocks: parsed.blocks.length,
        mandatoryReview: true,
        version: parsed.parserVersion,
        model: parsed.blocks[0]!.extensions,
      },
      null,
      2,
    ) + '\n',
  );
  const f = await jobFixture(pool, identity, actor),
    works = new Works(pool, identity),
    imports = new Imports(works, parser),
    input = {
      requestKey: randomUUID(),
      title: 'Scanned review',
      format: 'pdf',
      encoding: 'utf-8',
      bytes: bytes.toString('base64'),
    };
  const job = await imports.dryRun(actor, f.projectId, input);
  await assert.rejects(
    imports.commit(actor, f.projectId, job.id, { expectedVersion: 1, confirm: true }),
    /IMPORT_REVIEW_REQUIRED/,
  );
  const timed = new Imports(
    works,
    new DockerImportParser(new DockerScanner('vega-converter:local', 1, 8388608)),
  );
  const key = randomUUID();
  await assert.rejects(
    timed.dryRun(actor, f.projectId, { ...input, requestKey: key }),
    /IMPORT_PARSE_FAILED/,
  );
  await works.projects.run(actor, async (c) => {
    assert.equal(
      (await c.query('SELECT 1 FROM import_jobs WHERE request_key=$1', [key])).rowCount,
      0,
    );
    assert.equal(
      (await c.query('SELECT 1 FROM work_revisions WHERE project_id=$1', [f.projectId])).rowCount,
      0,
    );
  });
}
