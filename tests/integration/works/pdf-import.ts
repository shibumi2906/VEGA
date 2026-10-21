import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { DockerImportParser, validateImport } from '../../../packages/application/dist/index.js';
export async function verifyPdfImport() {
  const parser = new DockerImportParser(),
    parsed = await parser.parse(
      'pdf',
      await readFile('tests/fixtures/import/pdf/profile.pdf'),
      'utf-8',
    );
  validateImport(parsed);
  const expected = JSON.parse(
    await readFile('tests/fixtures/import/pdf/annotations.json', 'utf-8'),
  ) as { page: number; text: string; type: string }[];
  assert.deepEqual(
    parsed.blocks.map((b) => [b.source.page, b.text]),
    expected.map((b) => [b.page, b.text]),
  );
  const correct = parsed.blocks.filter((b, i) => b.type === expected[i]!.type).length,
    accuracy = correct / expected.length;
  assert.ok(accuracy >= 0.8);
  assert.ok(parsed.blocks.every((b) => b.source.bbox?.length === 4));
  assert.ok(parsed.issues.some((i) => i.code === 'PDF_READING_ORDER_REVIEW' && i.required));
  assert.ok(
    parsed.blocks
      .filter((b) => b.confidence < 0.85)
      .every((b) => parsed.issues.some((i) => i.blockId === b.id && i.required)),
  );
  await writeFile(
    'reviews/implementation/68.checks.json',
    JSON.stringify(
      {
        date: new Date().toISOString(),
        dataset: 'synthetic two-page profile.pdf',
        blocks: expected.length,
        textRecall: 1,
        typeAccuracy: accuracy,
        typeCorrect: correct,
        threshold: 0.8,
        pages: 2,
        geometry: 'baseline estimate; not exact glyph bounds',
        requiredReview: true,
      },
      null,
      2,
    ) + '\n',
  );
  await assert.rejects(parser.parse('pdf', Buffer.from('%PDF-1.4 corrupt'), 'utf-8'));
}
