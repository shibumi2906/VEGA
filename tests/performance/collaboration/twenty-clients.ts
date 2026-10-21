import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import * as Y from 'yjs';
import { chromium } from '@playwright/test';
import type { Actor, IdentityService } from '../../../packages/application/dist/index.js';
import { WorkingDocuments } from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { collaborationFixture } from '../../recovery/collaboration/sync.js';
interface Message {
  type: string;
  sequence: number;
  version: number;
  update: string;
  ack: { messageId: string } | null;
}
interface Harness {
  sockets: WebSocket[];
  messages: Message[][];
  timings: number[];
  pending: Record<string, number>;
}
export async function verifyTwentyClients(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  base: string,
  cookie: string,
  csrf: string,
  restart: () => Promise<void>,
) {
  const f = await collaborationFixture(pool, identity, actor),
    browser = await chromium.launch({
      ...(process.env.CI ? {} : { channel: 'chrome' }),
      headless: true,
    });
  const seed = structuredClone(f.document.nodes);
  seed.find((n) => n.id === f.block)!.data.type = 'scene_heading';
  seed.push({
    id: randomUUID(),
    parentId: seed.find((n) => n.kind === 'root')!.id,
    kind: 'scene',
    position: 1,
    data: { type: 'scene_heading' },
    text: 'EXT. PORT - DAY',
  });
  const head = (await f.works.head(actor, f.scope)).head;
  const seeded = await f.works.save(actor, f.scope, head, seed);
  await f.works.save(actor, f.scope, seeded.id, { restore: seeded.id });
  f.document = await new WorkingDocuments(f.works).open(actor, f.scope);
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  context.setDefaultTimeout(20000);
  await context.addCookies([
    {
      name: '__Host-vega_session',
      value: cookie.split('=')[1]!,
      url: base,
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
  const page = await context.newPage(),
    query = new URLSearchParams({ ...f.scope, documentId: f.document.id, epoch: f.document.epoch });
  query.delete('organizationId');
  const url = base.replace('https:', 'wss:') + '/v1/collaboration?' + query;
  const connect = async () => {
    await page.goto(base);
    await page.evaluate((url) => {
      const h: Harness = { sockets: [], messages: [], timings: [], pending: {} };
      Object.assign(window, { loadHarness: h });
      for (let i = 0; i < 20; i++) {
        const ws = new WebSocket(url);
        h.sockets.push(ws);
        h.messages.push([]);
        ws.onmessage = (e) => {
          const m = JSON.parse(String(e.data)) as Message;
          h.messages[i]!.push(m);
          if (m.ack && h.pending[m.ack.messageId] !== undefined) {
            h.timings.push(performance.now() - h.pending[m.ack.messageId]!);
            delete h.pending[m.ack.messageId];
          }
        };
      }
    }, url);
    await page
      .waitForFunction(() =>
        (window as unknown as { loadHarness: Harness }).loadHarness.messages.every((m) =>
          m.some((v) => v.type === 'sync'),
        ),
      )
      .catch(async (e) => {
        console.log(
          'CONNECT_FAILURE',
          await page.evaluate(() => {
            const h = (window as unknown as { loadHarness: Harness }).loadHarness;
            return { states: h.sockets.map((s) => s.readyState), messages: h.messages };
          }),
        );
        throw e;
      });
  };
  try {
    await connect();
    const initial = await page.evaluate(
      () => (window as unknown as { loadHarness: Harness }).loadHarness.messages[0]![0]!,
    );
    const docs = Array.from({ length: 20 }, () => new Y.Doc());
    const updates = docs.map((doc, i) => {
      doc.getText(f.block);
      Y.applyUpdate(doc, Buffer.from(initial.update, 'base64'));
      const vector = Y.encodeStateVector(doc);
      doc.getText(f.block).insert(0, `[client-${i}]`);
      return {
        type: 'update',
        messageId: randomUUID(),
        update: Buffer.from(Y.encodeStateAsUpdate(doc, vector)).toString('base64'),
      };
    });
    assert.ok(updates.every((u) => Buffer.byteLength(JSON.stringify(u)) <= 8192));
    await page.evaluate((updates) => {
      const h = (window as unknown as { loadHarness: Harness }).loadHarness;
      updates.forEach((u, i) => {
        h.pending[u.messageId] = performance.now();
        h.sockets[i]!.send(JSON.stringify(u));
      });
    }, updates);
    await page.waitForFunction(
      () => (window as unknown as { loadHarness: Harness }).loadHarness.timings.length === 20,
    );
    await page.waitForFunction(() =>
      (window as unknown as { loadHarness: Harness }).loadHarness.messages.every((m) =>
        m.some((v) => v.sequence === 20),
      ),
    );
    const timings = await page.evaluate(() =>
      (window as unknown as { loadHarness: Harness }).loadHarness.timings
        .slice()
        .sort((a, b) => a - b),
    );
    console.log('collaboration-20 ACK p95 ms', timings[Math.ceil(timings.length * 0.95) - 1]);
    const before = await page.evaluate(() =>
      (window as unknown as { loadHarness: Harness }).loadHarness.messages[0]!.filter(
        (m) => m.type === 'sync',
      ).at(-1)!,
    );
    const endpoint = `/v1/projects/${f.scope.projectId}/works/${f.scope.workId}/branches/${f.scope.branchId}`;
    const request = async (path: string, body: Record<string, unknown>) =>
      page.evaluate(
        async ({ path, body, csrf }) => {
          const r = await fetch(path, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-csrf-token': csrf,
              ...('expectedVersion' in body ? { 'if-match': `"v${body.expectedVersion}"` } : {}),
            },
            body: JSON.stringify(body),
          });
          if (!r.ok) throw new Error(await r.text());
          return r.json();
        },
        { path: endpoint + path, body, csrf },
      );
    await request('/scene-commands', {
      documentId: f.document.id,
      epoch: f.document.epoch,
      expectedVersion: before.version,
      sequence: 20,
      command: { type: 'moveScene', nodeId: f.block, beforeId: null },
    });
    const snapshot = await request('/snapshot-barrier', {
      documentId: f.document.id,
      epoch: f.document.epoch,
      sequence: 21,
      expectedHead: (await f.works.head(actor, f.scope)).head,
    });
    const expected = new Y.Doc();
    expected.getText(f.block);
    Y.applyUpdate(expected, Buffer.from(before.update, 'base64'));
    for (let i = 0; i < 20; i++)
      assert.ok(expected.getText(f.block).toString().includes(`[client-${i}]`));
    // A disconnected client's local edit remains unacknowledged until explicit reconnect/replay.
    const offline = docs[0]!,
      vector = Y.encodeStateVector(offline);
    offline.getText(f.block).insert(0, '[offline]');
    const pending = {
      type: 'update',
      messageId: randomUUID(),
      update: Buffer.from(Y.encodeStateAsUpdate(offline, vector)).toString('base64'),
    };
    await page.evaluate(() =>
      (window as unknown as { loadHarness: Harness }).loadHarness.sockets.forEach((s) => s.close()),
    );
    await page.goto('about:blank');
    await restart();
    await connect();
    const recovered = await page.evaluate(
      () => (window as unknown as { loadHarness: Harness }).loadHarness.messages[0]![0]!,
    );
    assert.equal(recovered.sequence, 21);
    assert.equal((await f.works.revision(actor, f.scope, snapshot.id)).hash, snapshot.hash);
    const after = new Y.Doc();
    after.getText(f.block);
    Y.applyUpdate(after, Buffer.from(recovered.update, 'base64'));
    assert.equal(after.getText(f.block).toString(), expected.getText(f.block).toString());
    await page.evaluate(
      (pending) =>
        (window as unknown as { loadHarness: Harness }).loadHarness.sockets[0]!.send(
          JSON.stringify(pending),
        ),
      pending,
    );
    await page.waitForFunction(() =>
      (window as unknown as { loadHarness: Harness }).loadHarness.messages[0]!.some(
        (m) => m.sequence === 22,
      ),
    );
    const p95 = timings[Math.ceil(timings.length * 0.95) - 1]!;
    await mkdir('artifacts/collaboration', { recursive: true });
    await writeFile(
      'artifacts/collaboration/twenty-clients.json',
      JSON.stringify(
        {
          date: new Date().toISOString(),
          clients: 20,
          simultaneousUpdates: 20,
          updateLimitBytes: 8192,
          ackMilliseconds: timings,
          p95,
          threshold: 500,
          recoveredSequence: 21,
          offlineSequence: 22,
          snapshotHash: snapshot.hash,
          scope: 'bounded local Chrome/PostgreSQL; not production soak',
          pass: p95 <= 500,
        },
        null,
        2,
      ) + '\n',
    );
    assert.ok(p95 <= 500, `ACK p95 ${p95.toFixed(1)} ms exceeds 500 ms`);
  } finally {
    await context.close();
    await browser.close();
  }
}
