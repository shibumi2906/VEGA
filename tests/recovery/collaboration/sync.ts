import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as Y from 'yjs';
import { chromium } from '@playwright/test';
import {
  Collaboration,
  Works,
  WorkingDocuments,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { WorksRepository, type Pool } from '../../../packages/persistence/src/index.js';
import { jobFixture } from '../jobs/leases.js';
export async function collaborationFixture(pool: Pool, identity: IdentityService, actor: Actor) {
  const f = await jobFixture(pool, identity, actor),
    works = new Works(pool, identity);
  const scope = await works.projects.run(actor, (c) =>
    new WorksRepository().create(c, actor.organizationId, f.projectId, 'Collaboration'),
  );
  const root = randomUUID(),
    block = randomUUID();
  await works.save(actor, scope, null, [
    { id: root, parentId: null, kind: 'root', position: 0, data: {} },
    {
      id: block,
      parentId: root,
      kind: 'scene',
      position: 0,
      data: { type: 'action' },
      text: 'Маяк',
    },
  ]);
  const document = await new WorkingDocuments(works).open(actor, scope);
  return { scope, document, works, block };
}
export async function verifyCollaboration(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  base: string,
  cookie: string,
) {
  const f = await collaborationFixture(pool, identity, actor);
  const browser = await chromium.launch({
    ...(process.env.CI ? {} : { channel: 'chrome' }),
    headless: true,
  });
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  await context.addCookies([
    {
      name: '__Host-vega_session',
      value: cookie.split('=')[1]!,
      url: base,
      secure: true,
      httpOnly: true,
      sameSite: 'Strict',
    },
  ]);
  try {
    const pages = await Promise.all([context.newPage(), context.newPage()]);
    const query = new URLSearchParams({
      ...f.scope,
      documentId: f.document.id,
      epoch: f.document.epoch,
    });
    query.delete('organizationId');
    const url = base.replace('https:', 'wss:') + '/v1/collaboration?' + query;
    for (const page of pages) {
      await page.goto(base);
      await page.evaluate((url) => {
        const ws = new WebSocket(url);
        Object.assign(window, { collabSocket: ws, collabMessages: [] });
        ws.onmessage = (e) =>
          (window as unknown as { collabMessages: unknown[] }).collabMessages.push(
            JSON.parse(String(e.data)),
          );
      }, url);
    }
    const messages = async (index: number) =>
      pages[index]!.evaluate(
        () =>
          (
            window as unknown as {
              collabMessages: {
                type: string;
                sequence: number;
                update: string;
                ack: { messageId: string } | null;
              }[];
            }
          ).collabMessages,
      );
    for (const page of pages)
      await page.waitForFunction(
        () => (window as unknown as { collabMessages: unknown[] }).collabMessages.length > 0,
      );
    const initial = (await messages(0))[0]!;
    const clients = [new Y.Doc(), new Y.Doc()];
    const updates = clients.map((doc, index) => {
      doc.getText(f.block);
      Y.applyUpdate(doc, Buffer.from(initial.update, 'base64'));
      const vector = Y.encodeStateVector(doc);
      doc.getText(f.block).insert(0, `[${index}]`);
      return {
        type: 'update',
        messageId: randomUUID(),
        update: Buffer.from(Y.encodeStateAsUpdate(doc, vector)).toString('base64'),
      };
    });
    await Promise.all(
      pages.map((page, i) =>
        page.evaluate(
          (value) =>
            (window as unknown as { collabSocket: WebSocket }).collabSocket.send(
              JSON.stringify(value),
            ),
          updates[i]!,
        ),
      ),
    );
    for (const page of pages)
      await page.waitForFunction(() =>
        (window as unknown as { collabMessages: { sequence: number }[] }).collabMessages.some(
          (m) => m.sequence === 2,
        ),
      );
    for (let i = 0; i < 2; i++) {
      const last = (await messages(i)).filter((m) => m.type === 'sync').at(-1)!;
      Y.applyUpdate(clients[i]!, Buffer.from(last.update, 'base64'));
      assert.match(clients[i]!.getText(f.block).toString(), /\[0\]/);
      assert.match(clients[i]!.getText(f.block).toString(), /\[1\]/);
    }
    await pages[0]!.evaluate(
      (value) =>
        (window as unknown as { collabSocket: WebSocket }).collabSocket.send(JSON.stringify(value)),
      updates[0]!,
    );
    await pages[0]!.waitForTimeout(150);
    assert.equal((await messages(0)).at(-1)!.sequence, 2);
    // An unrestricted Y.Map update is rejected without a sequence or publication.
    const invalid = new Y.Doc();
    invalid.getMap('metadata').set('approved', true);
    await pages[0]!.evaluate(
      (update) =>
        (window as unknown as { collabSocket: WebSocket }).collabSocket.send(
          JSON.stringify({ type: 'update', messageId: crypto.randomUUID(), update }),
        ),
      Buffer.from(Y.encodeStateAsUpdate(invalid)).toString('base64'),
    );
    await pages[0]!.waitForFunction(() =>
      (window as unknown as { collabMessages: { type: string }[] }).collabMessages.some(
        (m) => m.type === 'error',
      ),
    );
    await f.works.projects.run(actor, async (c) => {
      const s = (
        await c.query<{ sequence: number }>(
          'SELECT sequence FROM collaboration_state WHERE document_id=$1',
          [f.document.id],
        )
      ).rows[0]!;
      assert.equal(s.sequence, 2);
    });
    for (const page of pages)
      await page.evaluate(() =>
        (window as unknown as { collabSocket: WebSocket }).collabSocket.close(),
      );
    await pages[0]!.waitForTimeout(100);
    const service = new Collaboration(f.works);
    await assert.rejects(
      service.exchange(actor, f.scope, { documentId: randomUUID(), epoch: f.document.epoch }),
      /DOCUMENT_NOT_FOUND/,
    );
    await assert.rejects(
      service.exchange(
        actor,
        { ...f.scope, projectId: randomUUID() },
        { documentId: f.document.id, epoch: f.document.epoch },
      ),
      /WORK_NOT_FOUND/,
    );
    await f.works.projects.run(actor, (c) =>
      c.query(
        "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.write','deny',$4,$3)",
        [randomUUID(), actor.organizationId, actor.userId, f.scope.projectId],
      ),
    );
    await assert.rejects(
      service.exchange(actor, f.scope, {
        documentId: f.document.id,
        epoch: f.document.epoch,
        messageId: randomUUID(),
        update: updates[0]!.update,
      }),
      /ACCESS_DENIED/,
    );
    invalid.destroy();
    clients.forEach((d) => d.destroy());
  } finally {
    await context.close();
    await browser.close();
  }
}
