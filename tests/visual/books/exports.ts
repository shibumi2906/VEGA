import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import {
  BookExports,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { ChromeBookRenderer } from '../../../apps/worker/src/adapters/book-export.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { bookFixture } from '../../integration/books/model.js';
export async function verifyBookExports(pool: Pool, identity: IdentityService, actor: Actor) {
  const f = await bookFixture(pool, identity, actor);
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.export','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id],
    ),
  );
  const nodes = f.nodes.map((n) =>
    n.id === f.paragraph
      ? { ...n, text: 'The keeper watched the distant moon. '.repeat(50) }
      : n.data.type === 'table'
        ? {
            ...n,
            data: {
              ...n.data,
              rows: [
                ['Observation', 'Result'],
                ...Array.from({ length: 38 }, (_, i) => [
                  'Signal ' + i,
                  'The light remained visible from the northern shore.',
                ]),
              ],
            },
          }
        : n,
  );
  nodes.push({
    id: randomUUID(),
    parentId: f.chapter,
    kind: 'beat',
    position: 4,
    data: { type: 'paragraph' },
    text: 'كان الحارس يراقب الضوء. تساءل في نفسه عن سر الإشارة القادمة من القمر. '.repeat(8),
  });
  const saved = await f.books.save(actor, f.scope, f.saved.id, nodes),
    exports = new BookExports(f.books, new ChromeBookRenderer());
  await mkdir('artifacts/stage96', { recursive: true });
  for (const format of ['epub', 'docx', 'pdf']) {
    const job = await exports.create(actor, f.scope, saved.id, format),
      claimed = await exports.jobs.claim(actor, randomUUID());
    assert.equal(claimed!.id, job.id);
    await exports.execute(actor, {
      id: job.id,
      workerId: claimed!.lease_owner!,
      token: claimed!.fencing_token,
    });
    const output = await exports.get(actor, job.id);
    assert.equal(output.state, 'completed');
    assert.equal(output.revisionId, saved.id);
    assert.ok(output.artifactHash);
    await writeFile(`artifacts/stage96/book.${format}`, Buffer.from(output.bytes!, 'base64'));
    await writeFile(
      `artifacts/stage96/${format}-toolchain.json`,
      JSON.stringify(output.toolchain, null, 2),
    );
    assert.equal((await f.books.get(actor, f.scope)).hash, saved.hash);
  }
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,work_id,created_by) VALUES($1,$2,'user',$3,'works.export','deny',$4,$5,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id, f.scope.workId],
    ),
  );
  await assert.rejects(exports.create(actor, f.scope, saved.id, 'pdf'), /ACCESS_DENIED/);
}
