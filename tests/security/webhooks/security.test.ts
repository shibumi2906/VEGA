import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  publicWebhookAddress,
  webhookTarget,
  webhookSignature,
  verifyWebhook,
  sendWebhook,
} from '../../../packages/application/src/distribution/webhooks/security.js';
import { statisticsGroups } from '../../../packages/application/src/distribution/statistics/service.js';
import { webhookConfiguration } from '../../../packages/application/src/distribution/webhooks/service.js';
test('144: malformed operator key configuration never reveals secret fragments', () => {
  const saved = process.env.VEGA_WEBHOOK_KEYS_JSON;
  try {
    process.env.VEGA_WEBHOOK_KEYS_JSON = '{"webhook.test":{"secret":"PRIVATE-CANARY"';
    assert.throws(
      () => webhookConfiguration(),
      (error: Error) =>
        error.message === 'WEBHOOK_CONFIGURATION_INVALID' &&
        !error.message.includes('PRIVATE-CANARY'),
    );
  } finally {
    if (saved === undefined) delete process.env.VEGA_WEBHOOK_KEYS_JSON;
    else process.env.VEGA_WEBHOOK_KEYS_JSON = saved;
  }
});
test('144: SSRF literals, mixed DNS, rebinding and operator allowlist', async () => {
  for (const ip of [
    '0.0.0.0',
    '10.2.3.4',
    '100.64.1.2',
    '127.0.0.1',
    '169.254.169.254',
    '172.20.0.1',
    '192.168.2.4',
    '192.0.2.1',
    '198.18.1.1',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::ffff:8.8.8.8',
    'fc00::1',
    'fe80::1',
    '64:ff9b::1',
    '2001:db8::1',
    '2002:0808:0808::1',
  ])
    assert.equal(publicWebhookAddress(ip), false, ip);
  assert.equal(publicWebhookAddress('8.8.8.8'), true);
  assert.equal(publicWebhookAddress('2606:4700:4700::1111'), true);
  const policy = { allowedHosts: ['receiver.example'] },
    publicDns = async () => [{ address: '8.8.8.8', family: 4 }];
  for (const url of [
    'file:///etc/passwd',
    'https://127.0.0.1/',
    'https://2130706433/',
    'https://[::1]/',
    'http://receiver.example/',
    'https://user:pass@receiver.example/',
    'https://receiver.example:8443/',
    'https://other.example/',
    'https://receiver.example/#x',
    'https://receiver.example/?token=x',
  ])
    await assert.rejects(webhookTarget(url, policy, publicDns));
  assert.equal(
    (await webhookTarget('https://receiver.example/hook', policy, publicDns)).address,
    '8.8.8.8',
  );
  await assert.rejects(
    webhookTarget('https://receiver.example/hook', policy, async () => [
      { address: '8.8.8.8', family: 4 },
      { address: '127.0.0.1', family: 4 },
    ]),
    /ADDRESS_DENIED/,
  );
  let calls = 0;
  const rebind = async () => [
    { address: ++calls === 1 ? '8.8.8.8' : '169.254.169.254', family: 4 },
  ];
  await webhookTarget('https://receiver.example/hook', policy, rebind);
  await assert.rejects(
    webhookTarget('https://receiver.example/hook', policy, rebind),
    /ADDRESS_DENIED/,
  );
});
test('144: HMAC exact bytes, timestamp, replay and rotation', () => {
  const secret = randomBytes(32).toString('hex'),
    now = Date.now(),
    timestamp = String(Math.floor(now / 1000)),
    eventId = randomUUID(),
    body = '{"state":"published"}';
  const headers = {
    timestamp,
    eventId,
    signature: 'sha256=' + webhookSignature(secret, timestamp, eventId, body),
  };
  assert.equal(verifyWebhook(secret, headers, body, now, new Set()), true);
  assert.equal(verifyWebhook(secret, headers, body + ' ', now, new Set()), false);
  assert.equal(verifyWebhook(secret, headers, body, now + 301000, new Set()), false);
  assert.equal(verifyWebhook(secret, headers, body, now, new Set([eventId])), false);
  assert.equal(
    verifyWebhook(randomBytes(32).toString('hex'), headers, body, now, new Set()),
    false,
  );
});
test('144: actual local receiver requires explicit exact test URL; redirects never followed', async () => {
  let received = 0,
    redirectHits = 0;
  const server = createServer((req, res) => {
    if (req.url === '/target') {
      redirectHits++;
      res.end();
      return;
    }
    received++;
    res.writeHead(302, { location: '/target' });
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}/hook`;
    await assert.rejects(sendWebhook(url, { allowedHosts: [] }, '{}', {}), /URL_DENIED/);
    assert.equal(received, 0);
    await assert.rejects(
      sendWebhook(url, { allowedHosts: [], testReceiver: url }, '{}', {}),
      /HTTP_FAILED/,
    );
    assert.equal(received, 1);
    assert.equal(redirectHits, 0);
    await assert.rejects(
      sendWebhook(url + '/other', { allowedHosts: [], testReceiver: url }, '{}', {}),
      /URL_DENIED/,
    );
  } finally {
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  }
});
test('143: unavailable is distinct from zero; money, units and as-of stay separate', () => {
  const base = {
    simulator: false,
    state: 'published',
    asOf: '2026-10-23T00:00:00Z',
    availability: 'available' as const,
  };
  assert.deepEqual(statisticsGroups([{ ...base, availability: 'unavailable', metrics: [] }]), {
    availability: 'unavailable',
    groups: [],
  });
  const result = statisticsGroups([
    {
      ...base,
      metrics: [
        { name: 'views', unit: 'count', currency: null, value: 0 },
        { name: 'revenue', unit: 'money', currency: 'USD', value: 12 },
        { name: 'revenue', unit: 'money', currency: 'EUR', value: 8 },
      ],
    },
    {
      ...base,
      asOf: '2026-10-23T01:00:00Z',
      metrics: [{ name: 'revenue', unit: 'money', currency: 'USD', value: 3 }],
    },
  ]);
  assert.equal(result.groups.length, 4);
  assert.equal(result.groups[0]!.value, 0);
  assert.throws(
    () =>
      statisticsGroups([
        { ...base, metrics: [{ name: 'views', unit: 'money', currency: 'USD', value: 2 }] },
      ]),
    /INVALID/,
  );
});
