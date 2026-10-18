import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  Assets,
  Projects,
  digest,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
export async function verifyUploads(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const projects = new Projects(pool, identity),
    assets = new Assets(projects, storage);
  const p = await projects.create(actor, {
    name: 'Uploads',
    approverUserId: actor.userId,
    rightsHolder: { kind: 'person', name: 'Synthetic' },
  });
  await projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.write','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, p.id],
    ),
  );
  const bytes = Buffer.from('Real private S3 upload العربية'),
    hash = digest(bytes),
    input = { filename: 'own.txt', mime: 'text/plain', hash, size: bytes.length };
  const upload = await assets.create(actor, p.id, input);
  await assert.rejects(assets.finalize(actor, upload.id, hash), /UPLOAD_INCOMPLETE/);
  async function* broken() {
    yield bytes.subarray(0, 3);
    throw new Error('Interrupted');
  }
  await assert.rejects(assets.upload(actor, upload.id, broken()), /Interrupted/);
  assert.equal((await assets.get(actor, upload.id)).state, 'staging');
  async function* chunks() {
    yield bytes.subarray(0, 5);
    yield bytes.subarray(5);
  }
  await assets.upload(actor, upload.id, chunks());
  const results = await Promise.all([
    assets.finalize(actor, upload.id, hash),
    assets.finalize(actor, upload.id, hash),
  ]);
  assert.deepEqual(results[0], results[1]);
  assert.equal(results[0]!.state, 'quarantined');
  await assert.rejects(
    assets.finalize(actor, upload.id, '0'.repeat(64)),
    /UPLOAD_CHECKSUM_CONFLICT/,
  );
  assert.deepEqual(await storage.get('blobs/' + upload.id), bytes);
  await assert.rejects(
    storage.put('blobs/' + upload.id, Buffer.from('overwrite')),
    /IMMUTABLE_OBJECT_CONFLICT/,
  );
  assert.equal(
    (await fetch(storage.endpoint + '/' + storage.bucket + '/blobs/' + upload.id)).status,
    403,
  );
  return { assets, upload, hash, bytes, projectId: p.id };
}
