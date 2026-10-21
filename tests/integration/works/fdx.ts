import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DockerImportParser, validateImport } from '../../../packages/application/dist/index.js';
import { exportFdx } from '../../../packages/rendering/dist/fdx/index.js';
export async function verifyFdx() {
  const parser = new DockerImportParser(),
    first = await parser.parse(
      'fdx',
      await readFile('tests/fixtures/import/fdx/profile.fdx'),
      'utf-8',
    );
  validateImport(first);
  assert.ok(first.unsupported.includes('Paragraph.Type:Vendor Custom'));
  assert.ok(first.blocks[0]!.extensions.fdxRootChildren);
  const exported = exportFdx(first.blocks);
  assert.ok(exported.unsupported.length > 0);
  const second = await parser.parse('fdx', Buffer.from(exported.xml), 'utf-8');
  validateImport(second);
  assert.deepEqual(
    second.blocks.map((b) => [b.type, b.text, b.extensions.sceneNumber ?? null]),
    first.blocks.map((b) => [b.type, b.text, b.extensions.sceneNumber ?? null]),
  );
  assert.equal(
    (second.blocks[0]!.extensions.fdxAttributes as Record<string, string>).ID,
    'external-scene',
  );
  for (const entity of ['file:///etc/passwd', 'http://127.0.0.1:8000/secret'])
    await assert.rejects(
      parser.parse(
        'fdx',
        Buffer.from(
          `<!DOCTYPE FinalDraft [<!ENTITY x SYSTEM "${entity}">]><FinalDraft><Content><Paragraph Type="Action"><Text>&x;</Text></Paragraph></Content></FinalDraft>`,
        ),
        'utf-8',
      ),
    );
  await assert.rejects(parser.parse('fdx', Buffer.from('<FinalDraft><Content>'), 'utf-8'));
}
