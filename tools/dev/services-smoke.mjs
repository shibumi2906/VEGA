import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import { compose, localEnvironment } from './services.mjs';

localEnvironment();
const listing = compose(['ps', '--format', 'json'], { capture: true }).trim();
const services = listing.startsWith('[')
  ? JSON.parse(listing)
  : listing.split('\n').map((line) => JSON.parse(line));
assert.equal(services.length, 3);
for (const service of services) {
  assert.equal(service.Health, 'healthy');
  const published = service.Publishers.filter((port) => port.PublishedPort > 0);
  assert.ok(published.length > 0);
  assert.ok(
    published.every((port) => port.URL === '127.0.0.1'),
    'A VEGA port is not loopback-only',
  );
}
const readOnly = process.argv.includes('--verify-persistence');
if (!readOnly) {
  compose(
    [
      'exec',
      '-T',
      'postgres',
      'psql',
      '-U',
      'vega_operator',
      '-d',
      'vega_dev',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    {
      input: `
CREATE SCHEMA IF NOT EXISTS vega_dev_probe;
CREATE TABLE IF NOT EXISTS vega_dev_probe.persistence (id integer PRIMARY KEY, value text NOT NULL);
INSERT INTO vega_dev_probe.persistence VALUES (1, 'stage8-retained') ON CONFLICT (id) DO NOTHING;
BEGIN; CREATE TEMP TABLE smoke (value text); INSERT INTO smoke VALUES ('read-write'); SELECT value FROM smoke; ROLLBACK;
`,
    },
  );
}
const retained = compose(
  [
    'exec',
    '-T',
    'postgres',
    'psql',
    '-U',
    'vega_operator',
    '-d',
    'vega_dev',
    '-Atc',
    'SELECT value FROM vega_dev_probe.persistence WHERE id=1',
  ],
  { capture: true },
);
assert.equal(retained.trim(), 'stage8-retained');
const setupObject = readOnly
  ? ''
  : 'mc mb --ignore-existing local/vega-development-probe >/dev/null; printf stage8-retained | mc pipe local/vega-development-probe/probe >/dev/null; ';
compose([
  'exec',
  '-T',
  'objects',
  'sh',
  '-c',
  'set -e; mc alias set local http://127.0.0.1:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null; ' +
    setupObject +
    'test "$(mc cat local/vega-development-probe/probe)" = stage8-retained',
]);
const anonymous = await fetch('http://127.0.0.1:19000/vega-development-probe/probe');
assert.equal(anonymous.status, 403, 'S3 object must not be publicly readable');
const token = `vega-stage8-${randomUUID()}`;
const socket = connect({ host: '127.0.0.1', port: 11025 });
socket.setTimeout(5000, () => socket.destroy(new Error('SMTP timeout')));
const lines = createInterface({ input: socket, crlfDelay: Infinity })[Symbol.asyncIterator]();
async function response(code) {
  for (;;) {
    const next = await lines.next();
    assert.equal(next.done, false, 'SMTP closed before response');
    const match = /^(\d{3}) /.exec(next.value);
    if (match) {
      assert.equal(Number(match[1]), code);
      return;
    }
  }
}
try {
  await response(220);
  for (const [command, code] of [
    ['EHLO vega.local', 250],
    ['MAIL FROM:<sender@vega.test>', 250],
    ['RCPT TO:<receiver@vega.test>', 250],
    ['DATA', 354],
  ]) {
    socket.write(command + '\r\n');
    await response(code);
  }
  socket.write(
    `From: sender@vega.test\r\nTo: receiver@vega.test\r\nSubject: ${token}\r\n\r\nSynthetic VEGA smoke message.\r\n.\r\n`,
  );
  await response(250);
  socket.write('QUIT\r\n');
  await response(221);
} finally {
  socket.destroy();
}
const messages = await (await fetch('http://127.0.0.1:18025/api/v1/messages')).json();
assert.ok(
  messages.messages.some((message) => message.Subject === token),
  'SMTP message not visible in Mailpit',
);
console.log(
  readOnly
    ? 'PASS: DB/S3 markers retained after down/up, healthy loopback-only services, anonymous S3 denied, local SMTP delivery'
    : 'PASS: real PostgreSQL read/write, private S3 put/get, healthy loopback-only services, anonymous S3 denied, local SMTP delivery',
);
