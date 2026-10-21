import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DockerImportParser, validateImport } from '../../../packages/application/dist/index.js';
export async function verifyTextImport() {
  const parser = new DockerImportParser();
  const rtf = await parser.parse(
    'rtf',
    await readFile('tests/fixtures/import/text/profile.rtf'),
    'windows-1252',
  );
  validateImport(rtf);
  assert.ok(rtf.sourceText.includes('Hello Д world.'));
  assert.ok(rtf.sourceText.includes('Table cell'));
  assert.ok(rtf.unsupported.includes('rtf-destination-may-be-excluded:header'));
  const text = 'INT. ROOM - DAY\n<script>globalThis.executed=true</script>\nПривет 😀';
  for (const [format, encoding, bytes] of [
    ['txt', 'utf-8', Buffer.from(text)],
    ['paste', 'utf-8', Buffer.from(text)],
    ['txt', 'utf-16le', Buffer.from(text, 'utf16le')],
  ] as const) {
    const parsed = await parser.parse(format, bytes, encoding);
    validateImport(parsed);
    assert.equal(parsed.blocks.map((b) => b.text).join('\n'), text);
    for (const b of parsed.blocks)
      assert.equal(parsed.sourceText.slice(b.source.start, b.source.end), b.text);
  }
  assert.equal(
    (await parser.parse('txt', Buffer.from('cff0e8e2e5f2', 'hex'), 'windows-1251')).sourceText,
    'Привет',
  );
  await assert.rejects(parser.parse('txt', Buffer.from([255]), 'utf-8'));
  await assert.rejects(parser.parse('txt', Buffer.from('text'), 'unknown'));
  await assert.rejects(parser.parse('rtf', Buffer.from('{\\rtf1 broken'), 'utf-8'));
}
