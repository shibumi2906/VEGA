import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DockerImportParser, validateImport } from '../../../packages/application/dist/index.js';
export async function verifyDocx() {
  const parser = new DockerImportParser(),
    parsed = await parser.parse(
      'docx',
      await readFile('tests/fixtures/import/text/profile.docx'),
      'utf-8',
    );
  validateImport(parsed);
  assert.deepEqual(
    parsed.blocks.map((b) => b.text),
    [
      'INT. ROOM - DAY',
      'ALICE',
      'Hello & welcome.',
      'Table cell survives.',
      'Linked text survives.',
      'Header retained.',
    ],
  );
  assert.deepEqual(
    parsed.blocks.slice(0, 3).map((b) => b.type),
    ['scene_heading', 'character', 'dialogue'],
  );
  assert.ok(parsed.issues.some((i) => i.required));
  assert.ok(parsed.unsupported.includes('external-relationships-not-fetched'));
  assert.ok(parsed.unsupported.some((v) => v.startsWith('table-layout')));
  await assert.rejects(parser.parse('docx', Buffer.from('PK broken archive'), 'utf-8'));
}
