import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as Y from 'yjs';
import { chromium, expect } from '@playwright/test';
import {
  Collaboration,
  ScreenplayCommands,
  WorkingDocuments,
  Comments,
  type Actor,
  type IdentityService,
} from '../../packages/application/dist/index.js';
import type { Pool } from '../../packages/persistence/src/index.js';
import { collaborationFixture } from '../recovery/collaboration/sync.js';
export async function verifyStructure(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  base: string,
  cookie: string,
) {
  const f = await collaborationFixture(pool, identity, actor),
    documents = new WorkingDocuments(f.works),
    second = randomUUID();
  let d = await documents.command(actor, f.scope, {
    documentId: f.document.id,
    epoch: f.document.epoch,
    expectedVersion: f.document.version,
    command: { type: 'split', nodeId: f.block, newId: second, offset: 2 },
  });
  const sync = new Collaboration(f.works),
    commands = new ScreenplayCommands(sync),
    input = { documentId: d.id, epoch: d.epoch };
  let s = await sync.exchange(actor, f.scope, input);
  const revisionId = (await f.works.head(actor, f.scope)).head!,
    thread = await new Comments(sync).create(actor, f.scope, {
      ...input,
      revisionId,
      nodeId: f.block,
      start: 0,
      end: 1,
      body: 'Связь остаётся',
    });
  const split = await commands.apply(actor, f.scope, {
    ...input,
    expectedVersion: d.version,
    sequence: s.sequence,
    command: {
      type: 'splitScene',
      nodeId: f.block,
      atId: second,
      newId: randomUUID(),
      heading: 'EXT. PORT — NIGHT',
    },
  });
  d = split.document;
  s = await sync.exchange(actor, f.scope, input);
  const newHeading = d.nodes.find((n) => n.data.type === 'scene_heading')!;
  const move = await commands.apply(actor, f.scope, {
    ...input,
    expectedVersion: d.version,
    sequence: s.sequence,
    command: { type: 'moveScene', nodeId: newHeading.id, beforeId: f.block },
  });
  d = move.document;
  assert.equal(
    (await new Comments(sync).list(actor, f.scope)).items.find((t) => t.id === thread.id)!.node_id,
    f.block,
  );
  const undone = await commands.apply(actor, f.scope, {
    ...input,
    expectedVersion: d.version,
    sequence: move.sequence,
    command: { type: 'undo', commandId: move.id },
  });
  d = undone.document;
  const merge = await commands.apply(actor, f.scope, {
    ...input,
    expectedVersion: d.version,
    sequence: undone.sequence,
    command: { type: 'mergeScene', nodeId: f.block, sourceId: newHeading.id },
  });
  d = merge.document;
  assert.ok(d.nodes.some((n) => n.id === newHeading.id && n.data.type === 'action'));
  s = await sync.exchange(actor, f.scope, input);
  const doc = new Y.Doc();
  for (const n of d.nodes) doc.getText(n.id);
  Y.applyUpdate(doc, Buffer.from(s.update, 'base64'));
  const vector = Y.encodeStateVector(doc);
  doc.getText(f.block).insert(0, 'Чужая подтверждённая правка ');
  await sync.exchange(actor, f.scope, {
    ...input,
    messageId: randomUUID(),
    update: Buffer.from(Y.encodeStateAsUpdate(doc, vector)).toString('base64'),
  });
  await assert.rejects(
    commands.apply(actor, f.scope, {
      ...input,
      expectedVersion: d.version,
      sequence: s.sequence + 1,
      command: { type: 'undo', commandId: merge.id },
    }),
    /UNDO_STALE/,
  );
  doc.destroy();
  // Expire the synthetic direct service owner so the real API can acquire its room.
  await f.works.projects.run(actor, (c) =>
    c.query('UPDATE collaboration_state SET lease_until=clock_timestamp() WHERE document_id=$1', [
      d.id,
    ]),
  );
  const browser = await chromium.launch({
      ...(process.env.CI ? {} : { channel: 'chrome' }),
      headless: true,
    }),
    context = await browser.newContext({ ignoreHTTPSErrors: true });
  try {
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
    await page.goto(base + '/?project=' + f.scope.projectId + '&section=text');
    await page
      .getByRole('region', { name: 'Совместный сценарий' })
      .getByRole('button', { name: 'Collaboration', exact: true })
      .click();
    const structure = page.getByRole('region', { name: 'Структура сценария' });
    await expect(structure).toBeVisible();
    for (const mode of ['cards', 'timeline', 'links', 'outline']) {
      await structure.getByLabel('Режим структуры').selectOption(mode);
      await expect(structure).toContainText('Чужая подтверждённая правка');
    }
    await structure.getByRole('button', { name: new RegExp('1\\. Чужая') }).click();
    await expect(page.getByLabel('Текст ' + f.block)).toBeFocused();
  } finally {
    await context.close();
    await browser.close();
  }
}
