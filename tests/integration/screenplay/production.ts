import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  productionBaseline,
  lockedPages,
  lockLabels,
  contentChanges,
} from '../../../packages/rendering/dist/screenplay/index.js';
import {
  Production,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { collaborationFixture } from '../../recovery/collaboration/sync.js';
export async function verifyProduction(pool: Pool, identity: IdentityService, actor: Actor) {
  const nodes = Array.from({ length: 14 }, (_, i) => ({
      id: randomUUID(),
      parentId: null,
      kind: 'scene',
      position: i,
      data: { type: 'scene_heading' },
      text: 'Scene ' + (i + 1),
    })),
    baseline = productionBaseline(nodes),
    inserted = { ...nodes[0]!, id: randomUUID(), position: 12, text: 'Inserted' };
  const ids = nodes.map((n) => n.id);
  ids.splice(12, 0, inserted.id);
  assert.equal(lockLabels(ids, baseline.scenes).get(inserted.id), '12A');
  assert.equal(lockLabels(ids, baseline.scenes).get(nodes[12]!.id), '13');
  assert.deepEqual(contentChanges([...nodes].reverse(), baseline), []);
  const long = nodes.map((n) => ({ ...n, text: (n.text + ' ').repeat(400) })),
    pages = lockedPages(long, baseline);
  assert.ok(pages.some((p) => p.label === '1A'));
  assert.equal(
    pages
      .flatMap((p) => p.lines)
      .map((l) => l.text)
      .join(''),
    long.map((n) => n.text).join(''),
  );
  const longBaseline = productionBaseline(long);
  assert.deepEqual(
    lockedPages(long, longBaseline).map((p) => p.label),
    longBaseline.pages.map((p) => p.label),
  );
  const f = await collaborationFixture(pool, identity, actor),
    service = new Production(f.works),
    head = (await f.works.head(actor, f.scope)).head!,
    before = await f.works.revision(actor, f.scope, head);
  const saved = await service.create(actor, f.scope, {
    revisionId: head,
    label: 'Blue',
    date: '2026-10-18',
    color: 'blue',
  });
  assert.ok((await service.list(actor, f.scope)).items.some((i) => i.id === saved.id));
  assert.equal((await f.works.revision(actor, f.scope, head)).hash, before.hash);
}
