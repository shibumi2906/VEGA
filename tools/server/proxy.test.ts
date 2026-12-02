import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createConnection, createServer as createTcpServer } from 'node:net';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// Explicit integration check: install Caddy or set VEGA_CADDY_BIN. No DNS, TLS issuance or live service.
test(
  'actual Caddy enforces IP and basic auth for HTTP and WebSocket without leaking gateway credentials',
  { timeout: 30000 },
  async () => {
    const binary = process.env.VEGA_CADDY_BIN ?? 'caddy';
    const password = 'synthetic-proxy-test-password';
    const hash = spawnSync(binary, ['hash-password', '--plaintext', password], {
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.equal(hash.status, 0, 'Caddy unavailable: install it or set VEGA_CADDY_BIN');
    const root = await mkdtemp(join(tmpdir(), 'vega-proxy-'));
    const upstream = createServer((request, reply) => {
      reply.setHeader('content-type', 'application/json');
      reply.end(
        JSON.stringify({
          authorization: request.headers.authorization ?? null,
          cookie: request.headers.cookie,
        }),
      );
    });
    let upgrades = 0;
    upstream.on('upgrade', (request, socket) => {
      upgrades++;
      assert.equal(request.headers.authorization, undefined);
      assert.equal(request.headers.origin, 'https://vega.vcpath.us');
      const accept = createHash('sha1')
        .update(
          String(request.headers['sec-websocket-key']) + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11',
        )
        .digest('base64');
      socket.end(
        `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
      );
    });
    upstream.listen(0, '127.0.0.1');
    await once(upstream, 'listening');
    const upstreamPort = (upstream.address() as { port: number }).port;
    const free = createTcpServer();
    free.listen(0, '127.0.0.1');
    await once(free, 'listening');
    const port = (free.address() as { port: number }).port;
    await new Promise<void>((accept) => free.close(() => accept()));
    const template = await readFile('infra/server/Caddyfile', 'utf8');
    const accessTemplate = await readFile('infra/server/vega-access.caddy.example', 'utf8');
    const accessPath = join(root, 'access.caddy');
    const configPath = join(root, 'Caddyfile');
    const config =
      '{\n admin off\n auto_https off\n}\n' +
      template
        .replace('vega.vcpath.us {', `http://127.0.0.1:${port} {`)
        .replace('/etc/caddy/vega-access.caddy', accessPath.replaceAll('\\', '/'))
        .replace('127.0.0.1:3000', `127.0.0.1:${upstreamPort}`);
    const authorization = 'Basic ' + Buffer.from('vega:' + password).toString('base64');
    let child: ReturnType<typeof spawn> | undefined;
    let diagnostic = '';
    const stopProxy = async () => {
      if (child && child.exitCode === null && child.signalCode === null) {
        const exited = once(child, 'exit');
        child.kill();
        await exited;
      }
    };
    const startProxy = async (allowed: boolean) => {
      await stopProxy();
      await writeFile(
        accessPath,
        accessTemplate
          .replace('REPLACE_WITH_CADDY_PASSWORD_HASH', hash.stdout.trim())
          .replace('127.0.0.1/32 ::1/128', allowed ? '127.0.0.1/32 ::1/128' : '192.0.2.1/32'),
      );
      await writeFile(configPath, config);
      const check = spawnSync(
        binary,
        ['validate', '--config', configPath, '--adapter', 'caddyfile'],
        { encoding: 'utf8', windowsHide: true },
      );
      assert.equal(check.status, 0, check.stderr);
      diagnostic = '';
      child = spawn(binary, ['run', '--config', configPath, '--adapter', 'caddyfile'], {
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      child.stderr?.on('data', (chunk) => {
        diagnostic += String(chunk);
      });
      for (let attempt = 0; attempt < 100; attempt++) {
        try {
          const response = await fetch(`http://127.0.0.1:${port}/ready`, {
            signal: AbortSignal.timeout(500),
          });
          await response.body?.cancel();
          return;
        } catch {
          await delay(50);
        }
      }
      assert.fail('Caddy startup failed: ' + diagnostic);
    };
    const websocket = async (credentials?: string) => {
      const socket = createConnection({ host: '127.0.0.1', port });
      socket.setTimeout(3000, () => socket.destroy(new Error('Handshake timeout')));
      let bytes = '';
      try {
        await once(socket, 'connect');
        socket.write(
          `GET /v1/collaboration HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nOrigin: https://vega.vcpath.us\r\n${credentials ? 'Authorization: ' + credentials + '\r\n' : ''}\r\n`,
        );
        for await (const chunk of socket) {
          bytes += String(chunk);
          if (bytes.includes('\r\n\r\n')) break;
        }
        return bytes.split('\r\n')[0];
      } finally {
        socket.destroy();
      }
    };
    try {
      await startProxy(true);
      const url = `http://127.0.0.1:${port}`;
      assert.equal((await fetch(url)).status, 401);
      assert.equal(
        (
          await fetch(url, {
            headers: { authorization: 'Basic ' + Buffer.from('vega:wrong').toString('base64') },
          })
        ).status,
        401,
      );
      assert.deepEqual(
        await (
          await fetch(url, { headers: { authorization, cookie: '__Host-vega_session=synthetic' } })
        ).json(),
        {
          authorization: null,
          cookie: '__Host-vega_session=synthetic',
        },
      );
      assert.match((await websocket())!, /^HTTP\/1\.1 401/);
      assert.equal(upgrades, 0);
      assert.match((await websocket(authorization))!, /^HTTP\/1\.1 101/);
      assert.equal(upgrades, 1);
      await startProxy(false);
      assert.equal((await fetch(url)).status, 403);
      // A forged forwarding header cannot bypass the direct peer IP restriction.
      assert.equal(
        (await fetch(url, { headers: { authorization, 'x-forwarded-for': '192.0.2.1' } })).status,
        403,
      );
      assert.match((await websocket(authorization))!, /^HTTP\/1\.1 403/);
      assert.equal(upgrades, 1);
    } finally {
      await stopProxy();
      upstream.closeAllConnections();
      await new Promise<void>((accept) => upstream.close(() => accept()));
      await rm(root, { recursive: true, force: true });
    }
  },
);
