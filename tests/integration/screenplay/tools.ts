import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  Collaboration,
  ScreenplayTools,
  screenplayReport,
  WorkingDocuments,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { collaborationFixture } from '../../recovery/collaboration/sync.js';
export async function verifyTools(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  outsider: Actor,
) {
  const f = await collaborationFixture(pool, identity, actor),
    sync = new Collaboration(f.works),
    tools = new ScreenplayTools(sync),
    input = {
      documentId: f.document.id,
      epoch: f.document.epoch,
      query: 'Маяк',
      replacement: 'Башня',
      blockType: 'action',
    };
  const preview = await tools.preview(actor, f.scope, input);
  assert.equal(preview.matches, 1);
  assert.equal(preview.blocks, 1);
  const head = (await f.works.head(actor, f.scope)).head!,
    original = await f.works.revision(actor, f.scope, head);
  await tools.replace(actor, f.scope, {
    ...input,
    sequence: preview.sequence,
    previewHash: preview.hash,
  });
  assert.equal(
    (await sync.exchange(actor, f.scope, input)).nodes.find((n) => n.id === f.block)!.text,
    'Башня',
  );
  assert.equal((await f.works.revision(actor, f.scope, head)).hash, original.hash);
  await assert.rejects(
    tools.replace(actor, f.scope, {
      ...input,
      sequence: preview.sequence,
      previewHash: preview.hash,
    }),
    /REPLACE_PREVIEW_STALE/,
  );
  await assert.rejects(tools.report(outsider, f.scope, head), /ACCESS_DENIED/);
  const corpus = [
    ['scene_heading', 'INT. PORT — DAY'],
    ['character', 'ЛЕЯ'],
    ['dialogue', 'Один два три четыре пять'],
    ['hidden_note', 'SECRET'],
    ['action', 'Действие'],
  ].map(([type, text], i) => ({
    id: randomUUID(),
    parentId: null,
    kind: 'scene',
    position: i,
    data: { type, props: i === 4 ? ['фонарь'] : [] },
    text: text!,
  }));
  const report = screenplayReport(corpus);
  assert.equal(report.dialogueWords, 5);
  assert.equal(report.estimatedSeconds, 2);
  assert.equal(report.blocks, 4);
  assert.deepEqual(report.characters, ['ЛЕЯ']);
  assert.deepEqual(report.props, ['фонарь']);
  assert.equal(report.pages, 1);
  assert.ok(!JSON.stringify(report).includes('SECRET'));
  // Approved state disallows the same mass-change path.
  await f.works.lifecycle(actor, f.scope, {
    to: 'editing',
    expectedVersion: 1,
    revisionId: head,
    hash: original.hash,
    reason: 'Review',
  });
  await f.works.lifecycle(actor, f.scope, {
    to: 'approved',
    expectedVersion: 2,
    revisionId: head,
    hash: original.hash,
    reason: 'Synthetic exact revision',
  });
  await assert.rejects(tools.preview(actor, f.scope, input), /NEW_DRAFT_REQUIRED/);
  assert.equal((await f.works.revision(actor, f.scope, head)).hash, original.hash);
  void WorkingDocuments;
}
