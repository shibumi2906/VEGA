import assert from 'node:assert/strict';
import {
  CanonSnapshots,
  Continuity,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { canonFixture } from './versions.js';
export async function verifyCanonSnapshots(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  other: Actor,
) {
  const f = await canonFixture(pool, identity, actor),
    snapshots = new CanonSnapshots(new Continuity(f.canon));
  const assumption = await f.seeds.propose(actor, f.projectId, {
    seedId: f.seedId,
    origin: 'ai',
    source: 'simulator fixture',
    significant: true,
    statement: 'Maybe a second world',
  });
  const proposed = await snapshots.create(actor, f.projectId, f.branchId);
  assert.equal(proposed.kind, 'proposed');
  assert.equal(
    'approved_by' in (await snapshots.list(actor, f.projectId, f.branchId)).items[0]!,
    false,
  );
  await assert.rejects(
    snapshots.approve(actor, f.projectId, proposed.id, proposed.hash, 'Try'),
    /SIGNIFICANT_ASSUMPTIONS_UNRESOLVED/,
  );
  await f.seeds.decide(actor, f.projectId, assumption.id, {
    expectedVersion: 1,
    decision: 'rejected',
    reason: 'Do not add a world',
  });
  await assert.rejects(
    snapshots.approve(actor, f.projectId, proposed.id, proposed.hash, 'Stale'),
    /CANON_MANIFEST_STALE/,
  );
  const current = await snapshots.create(actor, f.projectId, f.branchId);
  await assert.rejects(
    snapshots.approve(other, f.projectId, current.id, current.hash, 'Wrong actor'),
  );
  const a = await snapshots.approve(actor, f.projectId, current.id, current.hash, 'Exact manifest');
  assert.deepEqual(
    await snapshots.approve(actor, f.projectId, current.id, current.hash, 'Replay'),
    a,
  );
  await assert.rejects(
    f.jobs.projects.run(actor, (c) =>
      c.query('UPDATE canon_snapshots SET manifest=$2 WHERE id=$1', [current.id, '{}']),
    ),
    /permission denied/,
  );
  assert.equal((await snapshots.list(actor, f.projectId, f.branchId)).items[0]!.kind, 'approved');
  return { ...f, snapshots };
}
