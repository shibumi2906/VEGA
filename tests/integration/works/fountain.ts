import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DockerImportParser, validateImport } from '../../../packages/application/dist/index.js';
import { exportFountain } from '../../../packages/rendering/dist/fountain/index.js';
export async function verifyFountain() {
  const parser = new DockerImportParser(),
    bytes = await readFile('tests/fixtures/import/fountain/profile.fountain');
  const first = await parser.parse('fountain', bytes, 'utf-8');
  validateImport(first);
  assert.equal(first.unsupported.length, 0);
  assert.ok(first.blocks.some((b) => b.type === 'dual_dialogue'));
  assert.ok(first.blocks.some((b) => b.extensions.extension === "CONT'D"));
  assert.ok(first.blocks.some((b) => b.type === 'action' && b.text.includes('literal *stars*.')));
  const exported = exportFountain(first.blocks);
  assert.deepEqual(exported.unsupported, []);
  const second = await parser.parse('fountain', Buffer.from(exported.text), 'utf-8');
  validateImport(second);
  const semantic = (value: typeof first) =>
    value.blocks.map((b) => ({
      type: b.type,
      text: b.text,
      parent: b.parentId ? value.blocks.find((p) => p.id === b.parentId)!.type : null,
      extension: b.extensions.extension ?? null,
      number: b.extensions.sceneNumber ?? null,
      kind: b.extensions.fountainKind ?? null,
    }));
  assert.deepEqual(semantic(second), semantic(first));
  const literals = await parser.parse(
    'fountain',
    Buffer.from('!INT. literal #1#\n\n!@NAME\n\n!\\*literal\\* \\[\\[note\\]\\]'),
    'utf-8',
  );
  assert.ok(literals.blocks.every((b) => b.type === 'action'));
  assert.equal(literals.blocks[2]!.text, '*literal* [[note]]');
  await assert.rejects(parser.parse('fountain', Buffer.from([255, 254, 255]), 'utf-8'));
}
