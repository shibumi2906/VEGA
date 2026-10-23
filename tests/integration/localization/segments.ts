import assert from 'node:assert/strict';
import {
  Localization,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { localizedTextHash } from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { bookFixture } from '../books/model.js';
export async function verifyLocalizationSegments(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
) {
  const f = await bookFixture(pool, identity, actor),
    loc = new Localization(f.works);
  const source = await loc.source(actor, f.scope, f.paragraph, 'en');
  assert.equal((await loc.source(actor, f.scope, f.paragraph, 'en')).id, source.id);
  const target = await loc.target(actor, f.project.id, source.id, {
    locale: 'ru',
    text: 'Хранитель выбирает путь.',
    expectedVersion: 0,
  });
  await loc.approve(
    actor,
    f.project.id,
    source.id,
    target.id,
    'text',
    localizedTextHash(target.text),
  );
  assert.equal((await loc.memory(actor, f.project.id, source.id, 'ru')).items[0]!.id, target.id);
  const other = await bookFixture(pool, identity, actor),
    otherSource = await loc.source(actor, other.scope, other.paragraph, 'en');
  assert.deepEqual((await loc.memory(actor, other.project.id, otherSource.id, 'ru')).items, []);
  await loc.saveGlossary(
    actor,
    f.project.id,
    'ru',
    [{ source: 'keeper', target: 'страж', forbidden: ['Хранитель'] }],
    0,
  );
  const issue = await loc.target(actor, f.project.id, source.id, {
    locale: 'ru',
    text: 'Хранитель',
    expectedVersion: 1,
  });
  assert.equal(issue.issues.length, 2);
  await assert.rejects(
    loc.approve(actor, f.project.id, source.id, issue.id, 'text', localizedTextHash(issue.text)),
    /APPROVAL_BLOCKED/,
  );
  const current = await f.books.get(actor, f.scope),
    nodes = current.nodes.map((n) =>
      n.id === f.paragraph ? { ...n, text: 'A keeper chooses another path.' } : n,
    );
  await f.books.save(actor, f.scope, current.id, nodes);
  const stale = await loc.get(actor, f.project.id, source.id);
  assert.equal(stale.stale, true);
  assert.equal(stale.targets[0]!.text, target.text);
  assert.ok(stale.approvals.some((a) => a.target_id === target.id));
  const next = await loc.source(actor, f.scope, f.paragraph, 'en');
  assert.equal(next.segment_id, source.segment_id);
  assert.notEqual(next.source_hash, source.source_hash);
  await assert.rejects(
    loc.target(actor, f.project.id, source.id, {
      locale: 'ru',
      text: 'Перезапись',
      expectedVersion: 0,
    }),
    /VERSION_CONFLICT/,
  );
  await assert.rejects(loc.get(actor, other.project.id, source.id), /SOURCE_NOT_FOUND/);
}
