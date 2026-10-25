import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { AiCredentialCipher } from '../../../packages/application/src/ai/credentials/cipher.js';
import { AiCredentials } from '../../../packages/application/dist/index.js';
import {
  IdentityError,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Projects } from '../../../packages/application/dist/index.js';
import { createApplication } from '../../../apps/api/dist/http/application.js';
import { configureAiCredentials } from '../../../apps/api/dist/modules/operations/ai-credentials.routes.js';

const syntheticKey = 'sk-proj-' + 'synthetic-test-only'.repeat(4);
const master = randomBytes(32).toString('hex');
const admin: Actor = {
  userId: randomUUID(),
  organizationId: randomUUID(),
  sessionId: randomUUID(),
  securityVersion: 1,
  role: 'admin',
};
const member: Actor = { ...admin, userId: randomUUID(), role: 'member' };

function fixture(encryptionKey: string | undefined = master) {
  const rows = new Map<
    string,
    { encrypted_key: string | null; version: number; updated_at: Date }
  >();
  const client = {
    async query(sql: string, values: unknown[]) {
      const org = String(values[0]);
      if (sql.startsWith('SELECT pg_advisory')) return { rows: [] };
      if (sql.startsWith('INSERT INTO ai_credentials')) {
        rows.set(org, {
          encrypted_key: values[1] as string | null,
          version: (rows.get(org)?.version ?? 0) + 1,
          updated_at: new Date(),
        });
        return { rows: [] };
      }
      const row = rows.get(org);
      if (sql.startsWith('SELECT encrypted_key IS NOT NULL'))
        return {
          rows: row
            ? [
                {
                  configured: row.encrypted_key !== null,
                  version: row.version,
                  updated_at: row.updated_at,
                },
              ]
            : [],
        };
      if (sql.startsWith('SELECT encrypted_key FROM')) return { rows: row ? [row] : [] };
      throw new Error('Unexpected test repository query');
    },
  };
  const identity = {
    config: { publicOrigin: 'https://vega.test' },
    async authenticate(token: string) {
      if (token === 'admin') return admin;
      if (token === 'member') return member;
      throw new IdentityError(401, 'SESSION_INVALID');
    },
    checkCsrf(_token: string, csrf: string) {
      if (csrf !== 'test-csrf') throw new IdentityError(403, 'CSRF_REJECTED');
    },
    async requireAdministrator(actor: Actor) {
      if (actor.role !== 'admin') throw new IdentityError(403, 'ADMIN_REQUIRED');
    },
  } as unknown as IdentityService;
  const projects = {
    identity,
    async run(actor: Actor, fn: (c: typeof client) => unknown) {
      return fn(client);
    },
    async loadActive() {
      return {};
    },
  } as unknown as Projects;
  return { service: new AiCredentials(projects, encryptionKey), rows, identity };
}

test('credential encryption authenticates tenant, master key and ciphertext; encryption is randomized', () => {
  const cipher = new AiCredentialCipher(master);
  const sealed = cipher.seal(syntheticKey, admin.organizationId);
  assert.equal(cipher.open(sealed, admin.organizationId), syntheticKey);
  assert.notEqual(sealed, cipher.seal(syntheticKey, admin.organizationId));
  assert.ok(!sealed.includes(syntheticKey));
  assert.throws(() => cipher.open(sealed, randomUUID()));
  assert.throws(() =>
    new AiCredentialCipher(randomBytes(32).toString('hex')).open(sealed, admin.organizationId),
  );
  assert.throws(() => cipher.open(sealed.slice(0, -2) + 'zz', admin.organizationId));
  assert.throws(() =>
    cipher.open(sealed.slice(0, -1) + (sealed.endsWith('0') ? '1' : '0'), admin.organizationId),
  );
});

test('save, replace and delete expose only metadata and reject stale admin changes', async () => {
  const { service, rows } = fixture();
  assert.equal((await service.status(admin)).version, 0);
  const saved = await service.save(admin, syntheticKey, 0);
  assert.equal(saved.configured, true);
  assert.equal(saved.verification, 'not_checked');
  assert.ok(!JSON.stringify(saved).includes(syntheticKey));
  assert.ok(!JSON.stringify([...rows.values()]).includes(syntheticKey));
  assert.equal(await service.loadForGeneration(admin, randomUUID()), syntheticKey);
  await assert.rejects(service.save(admin, syntheticKey, 0), /VERSION_CONFLICT/);
  const second = 'sk-proj-' + 'replacement-only'.repeat(4);
  await service.save(admin, second, 1);
  assert.equal(await service.loadForGeneration(admin, randomUUID()), second);
  const deleted = await service.remove(admin, 2);
  assert.equal(deleted.configured, false);
  assert.equal(deleted.version, 3);
  assert.equal(rows.get(admin.organizationId)!.encrypted_key, null);
  await assert.rejects(service.loadForGeneration(admin, randomUUID()), /API_KEY_REQUIRED/);
});

test('members and invalid keys are rejected; missing encryption setup never stores plaintext', async () => {
  const { service, rows } = fixture();
  await assert.rejects(service.status(member), /ADMIN_REQUIRED/);
  await assert.rejects(service.save(member, syntheticKey, 0), /ADMIN_REQUIRED/);
  await assert.rejects(service.remove(member, 0), /ADMIN_REQUIRED/);
  for (const key of ['', 'not-a-key', syntheticKey + '\nheader:value', 123])
    await assert.rejects(service.save(admin, key, 0), /API_KEY_INVALID/);
  assert.equal(rows.size, 0);
  const unavailable = fixture('');
  assert.equal((await unavailable.service.status(admin)).storageAvailable, false);
  await assert.rejects(unavailable.service.save(admin, syntheticKey, 0), /STORAGE_UNAVAILABLE/);
  assert.equal(unavailable.rows.size, 0);
});

test('HTTP credential routes enforce session, admin, origin, CSRF and optimistic version; never echo key', async () => {
  const { service, identity } = fixture();
  const app = await createApplication({ ready: async () => true });
  const server = app.getHttpAdapter().getInstance();
  configureAiCredentials(server, identity, service);
  const path = '/v1/admin/ai/openai-key';
  const headers = {
    cookie: '__Host-vega_session=admin',
    origin: 'https://vega.test',
    'x-csrf-token': 'test-csrf',
    'if-match': '"v0"',
  };
  try {
    assert.equal((await server.inject(path)).statusCode, 401);
    assert.equal(
      (await server.inject({ url: path, headers: { cookie: '__Host-vega_session=member' } }))
        .statusCode,
      403,
    );
    const payload = { apiKey: syntheticKey, expectedVersion: 0 };
    for (const extra of [
      { origin: 'https://other.test' },
      { 'x-csrf-token': 'wrong' },
      { cookie: '__Host-vega_session=member' },
    ])
      assert.equal(
        (
          await server.inject({
            method: 'POST',
            url: path,
            headers: { ...headers, ...extra },
            payload,
          })
        ).statusCode,
        403,
      );
    assert.equal(
      (
        await server.inject({
          method: 'POST',
          url: path,
          headers: { ...headers, 'if-match': '"v1"' },
          payload,
        })
      ).statusCode,
      412,
    );
    const saved = await server.inject({ method: 'POST', url: path, headers, payload });
    assert.equal(saved.statusCode, 200);
    assert.equal(saved.json().configured, true);
    assert.ok(!saved.body.includes(syntheticKey));
    assert.equal(saved.headers['cache-control'], 'no-store');
    const read = await server.inject({ url: path, headers });
    assert.deepEqual(Object.keys(read.json()).sort(), [
      'configured',
      'storageAvailable',
      'updatedAt',
      'verification',
      'version',
    ]);
    assert.ok(!read.body.includes(syntheticKey));
    assert.equal(
      (await server.inject({ method: 'POST', url: path, headers, payload })).statusCode,
      409,
    );
    const removed = await server.inject({
      method: 'POST',
      url: path + '/remove',
      headers: { ...headers, 'if-match': '"v1"' },
      payload: { expectedVersion: 1 },
    });
    assert.equal(removed.statusCode, 200);
    assert.equal(removed.json().configured, false);
  } finally {
    await app.close();
  }
});
