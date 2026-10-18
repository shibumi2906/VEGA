import assert from 'node:assert/strict';
import { test } from 'node:test';
import { performance } from 'node:perf_hooks';
import { mkdirSync, writeFileSync } from 'node:fs';
import * as Y from 'yjs';
import { Authority, anchorState } from './model.js';

test('20 clients converge after duplicated/reordered updates, disconnect and snapshot barrier', () => {
  const started = performance.now();
  const server = new Authority();
  server.doc.getText('scene-a').insert(0, 'Маяк');
  const initial = Y.encodeStateAsUpdate(server.doc);
  const clients = Array.from({ length: 20 }, () => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, initial);
    return doc;
  });
  const updates: { id: string; bytes: Uint8Array }[] = [];
  for (const [index, doc] of clients.entries()) {
    doc.on('update', (bytes: Uint8Array, origin: unknown) => {
      if (origin === 'local') updates.push({ id: `client-${index}`, bytes });
    });
    doc.transact(() => doc.getText('scene-a').insert(0, `[${index}]`), 'local');
  }
  // Last client remains offline until the other nineteen have acknowledged updates.
  for (const update of updates.slice(0, 19).reverse()) {
    const sequence = server.accept(update.id, 1, update.bytes);
    assert.equal(server.accept(update.id, 1, update.bytes), sequence);
  }
  const barrier = server.sequence;
  const snapshot = server.snapshot(barrier);
  const snapshotDoc = new Y.Doc();
  Y.applyUpdate(snapshotDoc, snapshot.update);
  assert.ok(!snapshotDoc.getText('scene-a').toString().includes('[19]'));
  const offline = updates[19]!;
  server.accept(offline.id, 1, offline.bytes);
  for (const client of clients)
    Y.applyUpdate(client, Y.encodeStateAsUpdate(server.doc, Y.encodeStateVector(client)));
  for (const client of clients)
    assert.equal(client.getText('scene-a').toString(), server.doc.getText('scene-a').toString());
  for (let index = 0; index < 20; index++)
    assert.ok(server.doc.getText('scene-a').toString().includes(`[${index}]`));
  assert.throws(() => server.snapshot(barrier), /BARRIER_NOT_CURRENT/);
  server.epoch++;
  assert.throws(() => server.accept('stale', 1, offline.bytes), /STALE_EPOCH/);
  const metrics = {
    clients: 20,
    acknowledged_updates: 20,
    bytes: updates.reduce((sum, item) => sum + item.bytes.length, 0),
    elapsed_ms: performance.now() - started,
    transport: 'in-process fault-injection; not production WebSocket load',
  };
  mkdirSync('artifacts/stage-12', { recursive: true });
  writeFileSync('artifacts/stage-12/metrics.json', JSON.stringify(metrics, null, 2));
  console.log(metrics);
  clients.forEach((doc) => doc.destroy());
  server.doc.destroy();
  snapshotDoc.destroy();
});

test('own undo preserves remote work; scene move preserves anchor and delete makes historical', () => {
  const server = new Authority();
  const a = new Y.Doc();
  const b = new Y.Doc();
  a.getText('scene-a').insert(0, 'Маяк');
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  const anchor = Y.createRelativePositionFromTypeIndex(a.getText('scene-a'), 2);
  const undo = new Y.UndoManager(a.getText('scene-a'), {
    trackedOrigins: new Set(['author-a']),
    captureTimeout: 0,
  });
  a.transact(() => a.getText('scene-a').insert(0, 'A'), 'author-a');
  b.transact(() => b.getText('scene-a').insert(0, 'B'), 'author-b');
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b), 'remote');
  undo.undo();
  assert.ok(a.getText('scene-a').toString().includes('B'));
  assert.ok(!a.getText('scene-a').toString().includes('A'));
  server.move('scene-a', 1, 0);
  assert.deepEqual(server.order, ['scene-b', 'scene-a']);
  assert.equal(anchorState(a, anchor, true).status, 'active');
  const resolved = anchorState(a, anchor, true);
  if (resolved.status === 'active')
    assert.equal(a.getText('scene-a').toString()[resolved.index], 'я');
  assert.equal(anchorState(a, anchor, false).status, 'historical');
  assert.throws(() => server.move('scene-a', 0, 0), /STALE_STRUCTURE/);
  assert.throws(() => server.move('missing', 0, 1), /INVALID_MOVE/);
  undo.destroy();
  a.destroy();
  b.destroy();
  server.doc.destroy();
});
