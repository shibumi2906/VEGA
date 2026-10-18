import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApplication } from '../../apps/api/dist/http/application.js';
import { ApiClient } from '../../packages/api-client/dist/index.js';
test('HTTP foundation headers, schemas, ETags, cursors and explicit errors', async () => {
  const app = await createApplication({
    ready: async () => true,
    contractProbe: true,
    cursorSecret: 'synthetic-only-secret-at-least-32-characters',
  });
  try {
    const server = app.getHttpAdapter().getInstance();
    const headers = { authorization: 'Bearer contract-test', 'x-correlation-id': 'contract_123' };
    assert.equal((await server.inject('/ready')).statusCode, 200);
    assert.equal((await server.inject('/__contract/resources')).statusCode, 401);
    const first = await server.inject({ url: '/__contract/resources?limit=3', headers });
    assert.equal(first.statusCode, 200);
    assert.equal(first.headers['x-correlation-id'], 'contract_123');
    assert.equal(first.headers.etag, '"v1"');
    const cursor = first.json().next_cursor;
    const second = await server.inject({
      url: `/__contract/resources?limit=3&cursor=${cursor}`,
      headers,
    });
    assert.deepEqual(
      second.json().items.map((x: { id: string }) => x.id),
      ['004', '005', '006'],
    );
    assert.equal(
      (await server.inject({ url: '/__contract/resources?limit=201', headers })).statusCode,
      422,
    );
    assert.equal(
      (await server.inject({ url: '/__contract/resources?cursor=invalid', headers })).statusCode,
      422,
    );
    const patch = (id: string, name: string, etag?: string) =>
      server.inject({
        method: 'PATCH',
        url: `/__contract/resources/${id}`,
        headers: { ...headers, ...(etag ? { 'if-match': etag } : {}) },
        payload: { name },
      });
    for (const [response, status] of [
      [await patch('999', 'x'), 404],
      [await patch('001', 'x'), 428],
      [await patch('001', 'x', '"v0"'), 412],
      [await patch('001', 'Item 2', '"v1"'), 409],
    ] as const) {
      assert.equal(response.statusCode, status);
      assert.ok(response.json().error.correlation_id);
    }
    assert.equal((await patch('001', 'Renamed', '"v1"')).headers.etag, '"v2"');
    assert.equal(
      (await server.inject({ url: `/__contract/resources?cursor=${cursor}`, headers })).statusCode,
      409,
    );
    for (let n = 0; n < 3; n++) {
      const r = await server.inject({ url: '/__contract/rate-limit', headers });
      assert.equal(r.statusCode, n < 2 ? 200 : 429);
      if (n === 2) assert.equal(r.headers['retry-after'], '60');
    }
    assert.equal((await server.inject('/missing')).statusCode, 404);
  } finally {
    await app.close();
  }
});
test('readiness does not report healthy when its dependency fails', async () => {
  const app = await createApplication({
    ready: async () => {
      throw new Error('private connection details');
    },
  });
  try {
    const r = await app.getHttpAdapter().getInstance().inject('/ready');
    assert.equal(r.statusCode, 503);
    assert.ok(!r.body.includes('private'));
    assert.equal(
      (await app.getHttpAdapter().getInstance().inject('/__contract/resources')).statusCode,
      404,
    );
  } finally {
    await app.close();
  }
});
test('generated client calls the actual HTTP foundation', async () => {
  const app = await createApplication({ ready: async () => true });
  try {
    await app.listen(0, '127.0.0.1');
    const client = new ApiClient(await app.getUrl());
    assert.equal((await client.getHealth()).status, 'ok');
    assert.equal((await client.getReadiness()).status, 'ready');
  } finally {
    await app.close();
  }
});
