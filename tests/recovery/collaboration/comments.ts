import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as Y from 'yjs';
import {
  Collaboration,
  Comments,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { collaborationFixture } from './sync.js';
export async function verifyComments(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  outsider: Actor,
) {
  const f = await collaborationFixture(pool, identity, actor),
    sync = new Collaboration(f.works),
    comments = new Comments(sync),
    input = { documentId: f.document.id, epoch: f.document.epoch };
  const initial = await sync.exchange(actor, f.scope, input),
    revisionId = (await f.works.head(actor, f.scope)).head!;
  const t = await comments.create(actor, f.scope, {
    ...input,
    revisionId,
    nodeId: f.block,
    start: 0,
    end: 4,
    body: 'Сохранить источник',
    suggestion: 'Башня',
    mentions: [actor.userId],
  });
  await assert.rejects(
    comments.create(actor, f.scope, {
      ...input,
      revisionId,
      nodeId: f.block,
      start: 0,
      end: 4,
      body: 'Secret',
      mentions: [outsider.userId],
    }),
    /MENTION_NOT_AVAILABLE/,
  );
  await assert.rejects(
    comments.reply(outsider, f.scope, t.id, { body: 'Guess ID' }),
    /ACCESS_DENIED/,
  );
  await comments.reply(actor, f.scope, t.id, { body: 'Ответ' });
  await comments.decide(actor, f.scope, t.id, { expectedVersion: 1, action: 'accept' });
  assert.equal((await comments.list(actor, f.scope)).items[0]!.suggestion_state, 'accepted');
  const immutable = await f.works.revision(actor, f.scope, revisionId);
  assert.equal(immutable.nodes.find((n) => n.id === f.block)!.text, 'Маяк');
  const s = await sync.exchange(actor, f.scope, input);
  assert.equal(s.nodes.find((n) => n.id === f.block)!.text, 'Башня');
  const next = await comments.create(actor, f.scope, {
    ...input,
    revisionId,
    nodeId: f.block,
    start: 0,
    end: 5,
    body: 'Якорь переживёт удаление',
  });
  const doc = new Y.Doc();
  for (const n of f.document.nodes) doc.getText(n.id);
  Y.applyUpdate(doc, Buffer.from(s.update, 'base64'));
  const vector = Y.encodeStateVector(doc);
  doc.getText(f.block).delete(0, 5);
  await sync.exchange(actor, f.scope, {
    ...input,
    messageId: randomUUID(),
    update: Buffer.from(Y.encodeStateAsUpdate(doc, vector)).toString('base64'),
  });
  const historical = (await comments.list(actor, f.scope)).items.find((i) => i.id === next.id)!;
  assert.equal(historical.anchor.status, 'historical');
  assert.equal(historical.fallback, 'Башня');
  assert.equal(historical.replies[0]!.body, 'Якорь переживёт удаление');
  doc.destroy();
  assert.ok(initial.update);
}
