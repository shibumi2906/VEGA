import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  BookRenderer,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { bookFixture } from '../../integration/books/model.js';
export async function verifyEpub(pool: Pool, identity: IdentityService, actor: Actor) {
  const f = await bookFixture(pool, identity, actor),
    asset = randomUUID();
  const nodes = f.nodes.map((n) =>
    n.kind === 'root'
      ? {
          ...n,
          data: {
            ...n.data,
            style: { ...(n.data.style as object), language: 'ar', font: 'NotoNaskhArabic' },
          },
        }
      : n.id === f.paragraph
        ? { ...n, text: 'كان الحارس يراقب الضوء. تساءل في نفسه عن سر الإشارة القادمة من القمر.' }
        : n,
  );
  nodes.push({
    id: randomUUID(),
    parentId: f.chapter,
    kind: 'beat',
    position: 4,
    data: {
      type: 'illustration',
      role: 'cover',
      assetVersionId: asset,
      alt: 'A small blue marker',
    },
    text: 'Reference marker',
  });
  const saved = await f.books.save(actor, f.scope, f.saved.id, nodes);
  const document = {
    revisionId: saved.id,
    hash: saved.hash,
    nodes,
    resources: [
      {
        versionId: asset,
        mime: 'image/png',
        bytes:
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=',
      },
    ],
  };
  const output = await new BookRenderer().render('epub', document);
  assert.ok(output.bytes.length > 1000);
  await mkdir('artifacts/stage95', { recursive: true });
  await writeFile('artifacts/stage95/book.epub', output.bytes);
  await writeFile('artifacts/stage95/book.json', JSON.stringify(document));
  const java = await promisify(execFile)(
    'java',
    ['-jar', 'var/tools/epubcheck/epubcheck-5.3.0/epubcheck.jar', 'artifacts/stage95/book.epub'],
    { windowsHide: true },
  );
  await writeFile('artifacts/stage95/epubcheck.log', java.stdout + java.stderr);
  assert.match(java.stdout + java.stderr, /No errors|0 errors/i);
  assert.equal((await f.books.get(actor, f.scope)).hash, saved.hash);
}
