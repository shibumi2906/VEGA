import assert from 'node:assert/strict';
import {
  Canon,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { verifySeeds } from './seeds.js';
export async function canonFixture(pool: Pool, identity: IdentityService, actor: Actor) {
  const f = await verifySeeds(pool, identity, actor),
    canon = new Canon(f.jobs.projects),
    branch = await canon.branch(actor, f.projectId, 'Main');
  const entity = await canon.entity(actor, f.projectId, {
    branchId: branch.id,
    kind: 'character',
    label: 'Hero',
  });
  return { ...f, canon, branchId: branch.id, entity };
}
export async function verifyCanonVersions(pool: Pool, identity: IdentityService, actor: Actor) {
  const f = await canonFixture(pool, identity, actor),
    alternate = await f.canon.branch(actor, f.projectId, 'Alternate');
  const alternateHero = await f.canon.entity(actor, f.projectId, {
    branchId: alternate.id,
    kind: 'character',
    label: 'Alternate hero',
    entityId: f.entity.id,
    expectedVersion: 0,
  });
  const input = {
    branchId: f.branchId,
    subjectVersionId: f.entity.versionId,
    predicate: 'eye_color',
    value: { type: 'string' as const, value: 'blue' },
    time: { calendar: 'story', unit: 'year' as const, from: 2000, to: null },
    sources: [{ kind: 'seed' as const, id: f.seedId }],
  };
  const first = await f.canon.fact(actor, f.projectId, input);
  const second = await f.canon.fact(actor, f.projectId, {
    ...input,
    factId: first.id,
    expectedVersion: 1,
    value: { type: 'string', value: 'green' },
  });
  assert.notEqual(first.versionId, second.versionId);
  assert.equal((await f.canon.view(actor, f.projectId, f.branchId)).facts[0]!.value.value, 'green');
  await assert.rejects(
    f.canon.fact(actor, f.projectId, { ...input, subjectVersionId: alternateHero.versionId }),
  );
  const other = await canonFixture(pool, identity, actor);
  await assert.rejects(
    f.canon.fact(actor, f.projectId, { ...input, subjectVersionId: other.entity.versionId }),
  );
  const old = await f.jobs.projects.run(actor, (c) =>
    c.query('SELECT value FROM canon_fact_versions WHERE id=$1', [first.versionId]),
  );
  assert.equal(old.rows[0].value.value, 'blue');
  for (const kind of ['location', 'object', 'organization', 'rule'] as const)
    await f.canon.entity(actor, f.projectId, { branchId: f.branchId, kind, label: kind });
  await f.canon.fact(actor, f.projectId, {
    ...input,
    predicate: 'knows',
    value: { type: 'entity', value: f.entity.versionId },
  });
  return f;
}
