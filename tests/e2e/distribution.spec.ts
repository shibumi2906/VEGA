import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import {
  Distribution,
  Releases,
  Layouts,
  Rights,
  Assets,
  Projects,
  Webhooks,
  verifyWebhook,
  type Actor,
  type IdentityService,
  type WebhookConfiguration,
} from '../../packages/application/dist/index.js';
import { Pool } from '../../packages/persistence/src/index.js';
import { configuration } from '../../tools/database/config.js';
import type { S3Storage } from '../../packages/platform/src/index.js';
import { verifyReleases } from '../integration/releases/lifecycle.js';
export async function verifyDistributionCenter(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  other: Actor,
  storage: S3Storage,
  base: string,
  cookie: string,
) {
  const f = await verifyReleases(pool, identity, actor, storage),
    s = new Distribution(f.service);
  // A preview holds a project lock while checking exact sources; nested reads must
  // share that transaction, including with a single available connection.
  const single = new Pool({ ...configuration('vega_test', 'app'), max: 1 });
  try {
    const small = new Distribution(
      new Releases(new Layouts(new Rights(new Assets(new Projects(single, identity), storage)))),
    );
    const preview = await small.preview(actor, f.projectId, f.releaseId, {
      version: 1,
      title: '预览',
      description: '自己的内容',
      locale: 'zh-Hans',
    });
    assert.deepEqual(preview.issues, []);
    assert.equal((await small.releases.list(actor, f.projectId)).items.length, 2);
    assert.equal((await small.list(actor, f.projectId)).items.length, 0);
  } finally {
    await single.end();
  }
  const captured: { eventId: string; body: string; version: string }[] = [],
    seen = new Set<string>();
  const oldKey = randomBytes(32).toString('hex'),
    newKey = randomBytes(32).toString('hex');
  let failure = true;
  const receiver = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8'),
        version = String(req.headers['x-vega-key-version']),
        eventId = String(req.headers['x-vega-event-id']);
      const valid = verifyWebhook(
        version === '1' ? oldKey : newKey,
        {
          timestamp: String(req.headers['x-vega-timestamp']),
          eventId,
          signature: String(req.headers['x-vega-signature']),
        },
        body,
        Date.now(),
        seen,
      );
      captured.push({ eventId, body, version });
      if (!valid) {
        res.writeHead(401);
        res.end();
        return;
      }
      if (failure) {
        res.writeHead(503);
        res.end('private receiver detail must never enter DB');
        return;
      }
      seen.add(eventId);
      res.end('ok');
    });
  });
  await new Promise<void>((resolve) => receiver.listen(0, '127.0.0.1', resolve));
  const address = receiver.address();
  assert.ok(address && typeof address !== 'string');
  const config: WebhookConfiguration = {
    network: { allowedHosts: [], testReceiver: `http://127.0.0.1:${address.port}/hook` },
    keys: { ['webhook.test-' + randomUUID()]: { version: 1, secret: oldKey } },
  };
  const ref = Object.keys(config.keys)[0]!,
    w = new Webhooks(s, config);
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    await assert.rejects(
      w.subscribe(other, f.projectId, {
        endpoint: config.network.testReceiver!,
        eventType: 'distribution.published',
        keyRef: ref,
      }),
    );
    const sub = await w.subscribe(actor, f.projectId, {
      endpoint: config.network.testReceiver!,
      eventType: 'distribution.published',
      keyRef: ref,
    });
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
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
    const page = await context.newPage();
    await page.goto(base + '/?project=' + f.projectId);
    const section = page.getByTestId('distribution-center');
    await expect(section.getByText('Локальный симулятор.', { exact: false })).toBeVisible();
    await section.getByLabel('Выпуск для публикации', { exact: true }).selectOption(f.releaseId);
    await section.getByLabel('Название публикации', { exact: true }).fill('Publicação brasileira');
    await section.getByLabel('Описание публикации', { exact: true }).fill('Conteúdo próprio.');
    await section.getByLabel('Язык публикации', { exact: true }).fill('pt-BR');
    await section.getByLabel('Возрастной профиль', { exact: true }).selectOption('12+');
    await section.getByRole('button', { name: 'Предпросмотр публикации', exact: true }).click();
    await expect(section.getByRole('status')).toHaveText('Предпросмотр публикации готов.');
    const publish = section.getByRole('button', {
      name: 'Поставить публикацию в очередь',
      exact: true,
    });
    await publish.click();
    await expect(section.getByRole('status')).toHaveText('Публикация поставлена в очередь.');
    await publish.click();
    await expect(publish).toBeEnabled();
    const rows = await s.list(actor, f.projectId);
    assert.equal(rows.items.length, 1);
    const op = rows.items[0]!;
    await assert.rejects(s.get(other, f.projectId, op.id));
    await assert.rejects(s.statistics(other, f.projectId, op.id));
    await assert.rejects(w.list(other, f.projectId));
    await assert.rejects(
      s.prepare(actor, f.projectId, f.releaseId, randomUUID(), {
        version: 1,
        title: '广告',
        description: '',
        locale: 'zh-Hans',
        ads: true,
      }),
      /UNSUPPORTED/,
    );
    const job = await s.releases.jobs.claim(actor, randomUUID(), 60000);
    assert.equal(job?.id, op.job_id);
    assert.ok(job);
    await s.execute(actor, { id: job.id, workerId: job.lease_owner!, token: job.fencing_token });
    await s.reconcile(actor, f.projectId, op.id);
    await s.reconcile(actor, f.projectId, op.id);
    assert.equal((await w.list(actor, f.projectId)).deliveries.length, 1);
    const first = await w.dispatchOne(actor, f.projectId);
    assert.equal(first?.state, 'retry');
    assert.equal((await w.list(actor, f.projectId)).deliveries[0]!.last_error, 'delivery_failed');
    // Retry is delayed and fenced; rotation keeps the business event ID.
    assert.equal(await w.dispatchOne(actor, f.projectId), null);
    const nextRef = 'webhook.rotate-' + randomUUID();
    const rotated = new Webhooks(s, {
      network: config.network,
      keys: { [nextRef]: { version: 2, secret: newKey } },
    });
    await rotated.configure(actor, f.projectId, sub.id, nextRef, true);
    await s.projects.run(actor, (c) =>
      c.query(
        "UPDATE webhook_deliveries SET next_attempt_at=now()-interval '1 second' WHERE subscription_id=$1",
        [sub.id],
      ),
    );
    failure = false;
    const delivered = await rotated.dispatchOne(actor, f.projectId);
    assert.equal(delivered?.state, 'delivered');
    assert.equal(captured.length, 2);
    assert.equal(captured[0]!.eventId, captured[1]!.eventId);
    assert.equal(captured[1]!.version, '2');
    const payload = JSON.parse(captured[1]!.body);
    assert.deepEqual(Object.keys(payload).sort(), [
      'eventId',
      'operationId',
      'projectId',
      'type',
      'version',
    ]);
    assert.equal(captured[0]!.body, captured[1]!.body);
    assert.equal(await rotated.dispatchOne(actor, f.projectId), null);
    await section.getByRole('button', { name: 'Обновить дистрибуцию', exact: true }).click();
    await section.getByRole('button', { name: 'Статистика ' + op.id, exact: true }).click();
    await expect(section.getByLabel('Статистика канала')).toContainText(
      'Данных нет. Это не нулевые показатели.',
    );
    await mkdir('artifacts/stage143', { recursive: true });
    await section.screenshot({ path: 'artifacts/stage143/distribution.png' });
    await section
      .getByRole('button', { name: 'Отозвать публикацию ' + op.id, exact: true })
      .click();
    await expect(
      section.getByText('Операция ' + op.id + ': Отозвано.', { exact: false }),
    ).toBeVisible();
    // DLQ after five failed attempts is visible and cannot be blindly retried.
    failure = true;
    const recallRef = 'webhook.recall-' + randomUUID(),
      recall = new Webhooks(s, {
        network: config.network,
        keys: { [recallRef]: { version: 1, secret: oldKey } },
      });
    await recall.subscribe(actor, f.projectId, {
      endpoint: config.network.testReceiver!,
      eventType: 'distribution.recalled',
      keyRef: recallRef,
    });
    await s.recall(actor, f.projectId, op.id);
    await s.projects.run(actor, (c) =>
      c.query("UPDATE webhook_deliveries SET attempts=4 WHERE state='pending' AND project_id=$1", [
        f.projectId,
      ]),
    );
    assert.equal((await recall.dispatchOne(actor, f.projectId))?.state, 'dlq');
    assert.equal(await recall.dispatchOne(actor, f.projectId), null);
    await assert.rejects(s.get(actor, randomUUID(), op.id), /NOT_FOUND/);
  } finally {
    await browser.close();
    await new Promise<void>((resolve, reject) =>
      receiver.close((e) => (e ? reject(e) : resolve())),
    );
  }
}
