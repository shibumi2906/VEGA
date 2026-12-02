import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serverConfig, initializeServerSecrets, serverSecrets } from './config.js';
import { createApplication } from '../../apps/api/dist/http/application.js';
import { IdentityService, identityDefaults } from '../../packages/application/dist/index.js';
import type { Pool } from '../../packages/persistence/src/index.js';
import { LocalSmtpMail } from '../../packages/application/dist/index.js';
import { BrevoMail, serverMail } from './mail.js';

test('Brevo sends transaction mail to the fixed HTTPS endpoint without changing links', async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const sender = serverMail(
    {
      VEGA_MAIL_TRANSPORT: 'brevo',
      VEGA_BREVO_API_KEY: 'synthetic-test-key',
      VEGA_MAIL_FROM_EMAIL: 'vega@example.org',
      VEGA_MAIL_FROM_NAME: 'VEGA',
    },
    async (input, init) => {
      calls.push({ url: String(input), init: init! });
      return new Response(JSON.stringify({ messageId: 'synthetic' }), { status: 201 });
    },
  );
  const text = 'Приглашение\nhttps://vega.vcpath.us/account/invite#token=synthetic';
  await sender.send({ to: 'tester@example.org', subject: 'Приглашение в VEGA', text });
  assert.equal(calls.length, 1);
  const { url, init } = calls[0]!;
  assert.equal(url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(init.method, 'POST');
  assert.equal(init.redirect, 'error');
  assert.equal(new Headers(init.headers).get('api-key'), 'synthetic-test-key');
  assert.ok(init.signal);
  assert.deepEqual(JSON.parse(String(init.body)), {
    sender: { email: 'vega@example.org', name: 'VEGA' },
    to: [{ email: 'tester@example.org' }],
    subject: 'Приглашение в VEGA',
    textContent: text,
  });
});

test('Brevo errors do not leak credentials, token mail or provider responses, and are not retried', async () => {
  let attempts = 0;
  const privateData = 'synthetic-secret-and-token';
  for (const status of [400, 401, 429, 500, 302]) {
    const sender = new BrevoMail(privateData, 'vega@example.org', 'VEGA', async () => {
      attempts++;
      return new Response(privateData, { status });
    });
    await assert.rejects(
      sender.send({ to: 'tester@example.org', subject: 'Test', text: privateData }),
      (error: Error) =>
        error.message === 'BREVO_DELIVERY_REJECTED' && !String(error.stack).includes(privateData),
    );
  }
  assert.equal(attempts, 5);
  const sender = new BrevoMail(privateData, 'vega@example.org', 'VEGA', async () => {
    attempts++;
    throw new Error(privateData);
  });
  await assert.rejects(
    sender.send({ to: 'tester@example.org', subject: 'Test', text: privateData }),
    (error: Error) =>
      error.message === 'BREVO_DELIVERY_UNCONFIRMED' && !String(error.stack).includes(privateData),
  );
  assert.equal(attempts, 6);
});

test('mail configuration fails closed and rejects invalid envelopes before network access', async () => {
  assert.ok(serverMail({}) instanceof LocalSmtpMail); // Existing installs keep their explicit local setup.
  assert.ok(serverMail({ VEGA_MAIL_TRANSPORT: 'mailpit' }) instanceof LocalSmtpMail);
  assert.throws(() => serverMail({ VEGA_MAIL_TRANSPORT: 'unknown' }), /VEGA_MAIL_TRANSPORT/);
  assert.throws(() => serverMail({ VEGA_MAIL_TRANSPORT: 'brevo' }), /BREVO_API_KEY_REQUIRED/);
  assert.throws(() => new BrevoMail('key', 'bad-address', 'VEGA'), /BREVO_FROM_EMAIL_INVALID/);
  assert.throws(
    () => new BrevoMail('key', 'vega@example.org', 'VEGA\r\nInjected'),
    /BREVO_FROM_NAME_INVALID/,
  );
  let attempts = 0;
  const sender = new BrevoMail('key', 'vega@example.org', 'VEGA', async () => {
    attempts++;
    return new Response(null, { status: 201 });
  });
  await assert.rejects(
    sender.send({ to: 'bad-address', subject: 'Test', text: 'test' }),
    /MAIL_ENVELOPE_INVALID/,
  );
  await assert.rejects(
    sender.send({ to: 'tester@example.org', subject: 'Test\r\nInjected', text: 'test' }),
    /MAIL_ENVELOPE_INVALID/,
  );
  assert.equal(attempts, 0);
});

test('server requires a canonical HTTPS origin and a valid loopback listener port', () => {
  for (const origin of [
    '',
    'http://vega.example.org',
    'https://vega.example.org/',
    'https://user:pass@vega.example.org',
    'https://vega.example.org/path',
    'https://vega.example.org?q=1',
    'https://vega.example.org#token',
  ]) {
    assert.throws(() => serverConfig({ VEGA_PUBLIC_ORIGIN: origin }), /HTTPS origin/);
  }
  for (const port of ['0', '65536', 'NaN', '2.5']) {
    assert.throws(
      () => serverConfig({ VEGA_PUBLIC_ORIGIN: 'https://vega.example.org', VEGA_PORT: port }),
      /VEGA_PORT/,
    );
  }
  assert.deepEqual(serverConfig({ VEGA_PUBLIC_ORIGIN: 'https://vega.example.org' }), {
    publicOrigin: 'https://vega.example.org',
    host: '127.0.0.1',
    port: 3000,
  });
});

test('explicit initialization preserves existing encryption keys and rejects corruption', () => {
  const root = mkdtempSync(join(tmpdir(), 'vega-server-'));
  const previous = process.cwd();
  try {
    process.chdir(root);
    assert.throws(() => serverSecrets());
    initializeServerSecrets();
    const first = serverSecrets();
    initializeServerSecrets();
    assert.deepEqual(serverSecrets(), first);
    assert.notEqual(first.csrfSecret, first.aiCredentialEncryptionKey);
    writeFileSync('var/dev/ai-credential-key', 'corrupted-existing-key');
    assert.throws(() => initializeServerSecrets(), /Invalid server secret/);
    assert.equal(readFileSync('var/dev/ai-credential-key', 'utf8'), 'corrupted-existing-key');
  } finally {
    process.chdir(previous);
    rmSync(root, { recursive: true, force: true });
  }
});

test('HTTPS proxy deployment keeps origin checks, secure cookies and trusted client IPs', async () => {
  const identity = new IdentityService(
    {} as Pool,
    {
      async hash() {
        return 'synthetic';
      },
      async verify() {
        return true;
      },
    },
    { async send() {} },
    {
      ...identityDefaults,
      publicOrigin: 'https://vega.example.org',
      csrfSecret: 'a'.repeat(64),
    },
  );
  const ips: string[] = [];
  identity.login = async (_email, _password, ip) => {
    ips.push(ip);
    return { token: 'a'.repeat(64), userId: 'test-user', csrfToken: 'test-csrf' };
  };
  const app = await createApplication({
    identity,
    trustedLoopbackProxy: true,
    ready: async () => true,
  });
  try {
    const server = app.getHttpAdapter().getInstance();
    const login = (origin: string, remoteAddress: string) =>
      server.inject({
        method: 'POST',
        url: '/v1/identity/login',
        remoteAddress,
        headers: { origin, 'x-forwarded-for': '198.51.100.7', 'x-forwarded-proto': 'https' },
        payload: {
          email: 'tester@example.org',
          password: 'a-long-synthetic-password',
          device: 'test',
        },
      });
    assert.equal((await login('https://evil.example.org', '127.0.0.1')).statusCode, 403);
    assert.equal(ips.length, 0);
    const response = await login('https://vega.example.org', '127.0.0.1');
    assert.equal(response.statusCode, 200);
    assert.equal(ips[0], '198.51.100.7');
    assert.match(
      String(response.headers['set-cookie']),
      /__Host-vega_session=.*; Path=\/; Secure; HttpOnly; SameSite=Lax/,
    );
    assert.equal((await login('https://vega.example.org', '203.0.113.9')).statusCode, 200);
    assert.equal(ips[1], '203.0.113.9');
    assert.equal((await server.inject('/__contract/resources')).statusCode, 404);
  } finally {
    await app.close();
  }
});
