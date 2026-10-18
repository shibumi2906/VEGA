import assert from 'node:assert/strict';
import { request } from 'node:https';
import { randomUUID } from 'node:crypto';
import {
  AssetScanner,
  DockerScanner,
  digest,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { verifyUploads } from '../../integration/works/uploads.js';
export async function verifyDownloads(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
  base: string,
  cookie: string,
  otherCookie: string,
) {
  const f = await verifyUploads(pool, identity, actor, storage);
  const get = (id: string, session = cookie, range?: string, onData?: () => void) =>
    new Promise<{ status: number; bytes: Buffer }>((resolve, reject) => {
      const req = request(
        base + '/v1/assets/' + id + '/download',
        { headers: { cookie: session, ...(range ? { range } : {}) }, rejectUnauthorized: false },
        (res) => {
          const chunks: Buffer[] = [];
          const finish = () => resolve({ status: res.statusCode!, bytes: Buffer.concat(chunks) });
          res.on('data', (b: Buffer) => {
            chunks.push(b);
            onData?.();
          });
          res.on('end', finish);
          res.on('aborted', finish);
          res.on('error', () => {});
        },
      );
      req.on('error', reject);
      req.end();
    });
  assert.equal((await get(f.upload.id)).status, 409);
  await new AssetScanner(f.assets, new DockerScanner()).scan(actor, f.upload.id);
  assert.deepEqual((await get(f.upload.id)).bytes, f.bytes);
  assert.equal((await get(f.upload.id, otherCookie)).status, 403);
  const ranged = await get(f.upload.id, cookie, 'bytes=0-3');
  assert.equal(ranged.status, 206);
  assert.deepEqual(ranged.bytes, f.bytes.subarray(0, 4));
  assert.equal((await get(f.upload.id, cookie, 'bytes=999999-')).status, 416);
  const bytes = Buffer.alloc(8 * 1024 * 1024, 65),
    hash = digest(bytes);
  const large = await f.assets.create(actor, f.projectId, {
    filename: 'large.txt',
    mime: 'text/plain',
    hash,
    size: bytes.length,
  });
  async function* body() {
    yield bytes;
  }
  await f.assets.upload(actor, large.id, body());
  await f.assets.finalize(actor, large.id, hash);
  await new AssetScanner(f.assets, new DockerScanner()).scan(actor, large.id);
  let revocation: Promise<unknown> | undefined,
    at = 0;
  const streamed = await get(large.id, cookie, undefined, () => {
    if (revocation) return;
    at = Date.now();
    revocation = f.assets.projects.run(actor, (c) =>
      c.query(
        "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.read','deny',$4,$3)",
        [randomUUID(), actor.organizationId, actor.userId, f.projectId],
      ),
    );
  });
  await revocation;
  const elapsed = Date.now() - at;
  assert.ok(streamed.bytes.length < bytes.length);
  assert.ok(elapsed < 1000, 'revoke to cancel ' + elapsed + 'ms');
  assert.equal((await get(large.id, cookie, 'bytes=0-99')).status, 403);
  console.log({ download_revocation_ms: elapsed, already_sent_bytes: streamed.bytes.length });
}
