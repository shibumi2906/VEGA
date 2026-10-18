import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as Y from 'yjs';
import {
  Collaboration,
  WorkingDocuments,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { collaborationFixture } from './sync.js';
export async function verifyBarrier(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  owner: Pool,
) {
  const f = await collaborationFixture(pool, identity, actor),
    service = new Collaboration(f.works),
    input = { documentId: f.document.id, epoch: f.document.epoch };
  const initial = await service.exchange(actor, f.scope, input),
    client = new Y.Doc();
  client.getText(f.block);
  Y.applyUpdate(client, Buffer.from(initial.update, 'base64'));
  const edit = async (text: string) => {
    const vector = Y.encodeStateVector(client);
    client.getText(f.block).insert(client.getText(f.block).length, text);
    const update = Buffer.from(Y.encodeStateAsUpdate(client, vector)).toString('base64'),
      messageId = randomUUID();
    return {
      result: await service.exchange(actor, f.scope, { ...input, update, messageId }),
      update,
      messageId,
    };
  };
  const first = await edit(' S');
  const head = (await f.works.head(actor, f.scope)).head;
  await assert.rejects(
    service.snapshot(actor, f.scope, { ...input, sequence: 0, expectedHead: head }),
    /BARRIER_SEQUENCE_CONFLICT/,
  );
  const snapshot = await service.snapshot(actor, f.scope, {
    ...input,
    sequence: 1,
    expectedHead: head,
  });
  assert.equal(
    (await f.works.revision(actor, f.scope, snapshot.id)).nodes.find((n) => n.id === f.block)!.text,
    'Маяк S',
  );
  await edit(' after');
  assert.equal((await f.works.revision(actor, f.scope, snapshot.id)).hash, snapshot.hash);
  const replay = await service.exchange(actor, f.scope, {
    ...input,
    update: first.update,
    messageId: first.messageId,
  });
  assert.equal(replay.ack!.sequence, 1);
  assert.equal(replay.sequence, 2);
  await f.works.projects
    .run(actor, async (c) => {
      const checkpoint = (
        await c.query<{ state: Buffer }>(
          'SELECT state FROM collaboration_checkpoints WHERE document_id=$1',
          [f.document.id],
        )
      ).rows[0]!;
      const updates = (
        await c.query<{ bytes: Buffer }>(
          'SELECT bytes FROM collaboration_payloads WHERE document_id=$1 ORDER BY sequence',
          [f.document.id],
        )
      ).rows;
      assert.equal(updates.length, 1);
      const recovered = new Y.Doc();
      recovered.getText(f.block);
      Y.applyUpdate(recovered, checkpoint.state);
      for (const u of updates) Y.applyUpdate(recovered, u.bytes);
      assert.equal(recovered.getText(f.block).toString(), 'Маяк S after');
      recovered.destroy();
      await assert.rejects(
        c.query('DELETE FROM collaboration_payloads WHERE document_id=$1', [f.document.id]),
        /CHECKPOINT_REQUIRED/,
      );
    })
    .catch((e) => {
      if (!String(e).includes('current transaction is aborted')) throw e;
    });
  const next = new Collaboration(f.works);
  await assert.rejects(next.exchange(actor, f.scope, input), /ROOM_OWNER_BUSY/);
  await owner.query(
    "UPDATE collaboration_state SET lease_until=clock_timestamp()-interval '1 second' WHERE document_id=$1",
    [f.document.id],
  );
  const restarted = await next.exchange(actor, f.scope, input);
  const resumed = new Y.Doc();
  resumed.getText(f.block);
  Y.applyUpdate(resumed, Buffer.from(restarted.update, 'base64'));
  assert.equal(resumed.getText(f.block).toString(), 'Маяк S after');
  await f.works.save(actor, f.scope, (await f.works.head(actor, f.scope)).head, {
    restore: snapshot.id,
  });
  const restored = await new WorkingDocuments(f.works).open(actor, f.scope);
  assert.notEqual(restored.epoch, f.document.epoch);
  await assert.rejects(next.exchange(actor, f.scope, input), /STALE_EPOCH/);
  assert.equal((await f.works.revision(actor, f.scope, snapshot.id)).hash, snapshot.hash);
  const fresh = await next.exchange(actor, f.scope, {
    documentId: restored.id,
    epoch: restored.epoch,
  });
  assert.equal(fresh.sequence, 0);
  assert.equal(fresh.nodes.find((n) => n.id === f.block)!.text, 'Маяк S');
  client.destroy();
  resumed.destroy();
}
