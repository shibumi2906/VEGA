import { request as httpsRequest } from 'node:https';
import { canonicalJson, contentHash } from '../../../packages/domain/dist/index.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  Idempotency,
  Assets,
  Projects,
  digest,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
type Response = {
  status: number;
  json: Record<string, unknown>;
  headers: import('node:http').IncomingHttpHeaders;
};
export async function verifyIdempotency(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
  http: (body: unknown, key: string) => Promise<Response>,
  base: string,
  cookie: string,
  csrf: string,
) {
  const projects = new Projects(pool, identity),
    assets = new Assets(projects, storage),
    idempotency = new Idempotency(pool);
  const project = await projects.create(actor, {
    name: 'Idempotency',
    approverUserId: actor.userId,
    rightsHolder: { kind: 'person', name: 'Synthetic' },
  });
  await projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.write','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, project.id],
    ),
  );
  const input = {
    filename: 'one.txt',
    mime: 'text/plain',
    hash: digest(Buffer.from('one')),
    size: 3,
  };
  let release!: () => void, entered!: () => void;
  const gate = new Promise<void>((r) => (release = r)),
    started = new Promise<void>((r) => (entered = r)),
    key = randomUUID();
  const first = idempotency.execute(actor, 'controlled', key, input, async () => {
    const object = await assets.create(actor, project.id, input);
    entered();
    await gate;
    return object;
  });
  await started;
  await assert.rejects(
    idempotency.execute(actor, 'controlled', key, input, async () => {
      throw new Error('must not execute');
    }),
    /IDEMPOTENCY_IN_PROGRESS/,
  );
  release();
  const saved = await first;
  const replay = await idempotency.execute(actor, 'controlled', key, input, async () => {
    throw new Error('must not execute');
  });
  assert.deepEqual(replay, saved);
  await assert.rejects(
    idempotency.execute(actor, 'controlled', key, { ...input, size: 4 }, async () => ({})),
    /IDEMPOTENCY_BODY_CONFLICT/,
  );
  const failedKey = randomUUID();
  await assert.rejects(
    idempotency.execute(actor, 'controlled', failedKey, input, async () => {
      await assets.create(actor, project.id, input);
      throw new Error('rollback after object');
    }),
    /rollback after object/,
  );
  const count = await projects.run(actor, (c) =>
    c.query('SELECT count(*)::int AS n FROM asset_uploads WHERE project_id=$1', [project.id]),
  );
  assert.equal(count.rows[0].n, 1);
  const body = { ...input, projectId: project.id },
    httpKey = randomUUID();
  const results = await Promise.all([http(body, httpKey), http(body, httpKey)]);
  assert.ok(results.some((r) => r.status === 200));
  assert.ok(results.every((r) => [200, 409].includes(r.status)));
  const committed = results.find((r) => r.status === 200)!;
  const retry = await http(body, httpKey);
  assert.equal(retry.status, 200);
  assert.deepEqual(retry.json, committed.json);
  assert.equal(retry.headers['x-operation-id'], committed.headers['x-operation-id']);
  assert.ok(retry.headers['x-operation-id']);
  assert.equal((await http({ ...body, filename: 'different.txt' }, httpKey)).status, 409);
  const final = await projects.run(actor, (c) =>
    c.query('SELECT count(*)::int AS n FROM asset_uploads WHERE project_id=$1', [project.id]),
  );
  assert.equal(final.rows[0].n, 2);
  const lostKey = randomUUID();
  await new Promise<void>((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = httpsRequest(
      base + '/v1/assets/uploads',
      {
        method: 'POST',
        rejectUnauthorized: false,
        headers: {
          origin: base,
          cookie,
          'x-csrf-token': csrf,
          'content-type': 'application/json',
          'content-length': String(Buffer.byteLength(payload)),
          'idempotency-key': lostKey,
        },
      },
      (res) => {
        assert.equal(res.statusCode, 200);
        res.destroy();
        req.destroy();
        resolve();
      },
    );
    req.on('error', reject);
    req.end(payload);
  });
  assert.equal((await http(body, lostKey)).status, 200);
  const afterLost = await projects.run(actor, (c) =>
    c.query('SELECT count(*)::int AS n FROM asset_uploads WHERE project_id=$1', [project.id]),
  );
  assert.equal(afterLost.rows[0].n, 3);
  const expiredKey = randomUUID(),
    operationId = randomUUID();
  await projects.run(actor, async (c) => {
    await c.query(
      'INSERT INTO business_operations(id,organization_id,actor_id,scope) VALUES($1,$2,$3,$4)',
      [operationId, actor.organizationId, actor.userId, 'expired'],
    );
    await c.query(
      "INSERT INTO idempotency_records(organization_id,actor_id,scope,key,request_hash,operation_id,state,result,expires_at) VALUES($1,$2,'expired',$3,$4,$5,'completed','{}',clock_timestamp()-interval '1 second')",
      [
        actor.organizationId,
        actor.userId,
        expiredKey,
        contentHash(canonicalJson(input)),
        operationId,
      ],
    );
  });
  await assert.rejects(
    idempotency.execute(actor, 'expired', expiredKey, input, async () => ({})),
    /IDEMPOTENCY_KEY_EXPIRED/,
  );
}
