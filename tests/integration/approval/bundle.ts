import assert from 'node:assert/strict';
import {
  Works,
  CanonSnapshots,
  Continuity,
  ApproveBundle,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { canonFixture } from '../canon/versions.js';
import { randomUUID } from 'node:crypto';
export async function verifyApprovalBundle(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  other: Actor,
) {
  const f = await canonFixture(pool, identity, actor),
    works = new Works(pool, identity),
    canon = new CanonSnapshots(new Continuity(f.canon)),
    bundle = new ApproveBundle(works, canon);
  const scope = await works.projects.run(actor, (c) =>
    works.repository.create(c, actor.organizationId, f.projectId, 'Selected'),
  );
  const revision = await works.save(actor, scope, null, [
    { id: randomUUID(), parentId: null, kind: 'root', position: 0, data: {} },
  ]);
  await works.lifecycle(actor, scope, {
    to: 'editing',
    expectedVersion: 1,
    revisionId: revision.id,
    hash: revision.hash,
    reason: 'Ready',
  });
  const snap = await canon.create(actor, f.projectId, f.branchId),
    selection = {
      canonId: snap.id,
      revisions: [{ scope, revisionId: revision.id, hash: revision.hash, version: 2 }],
    };
  const review = await bundle.preview(actor, f.projectId, selection);
  assert.ok(review.manifest);
  assert.ok(review.costs);
  assert.equal((await canon.list(actor, f.projectId, f.branchId)).items[0]!.kind, 'proposed');
  const a = await f.seeds.propose(actor, f.projectId, {
    seedId: f.seedId,
    origin: 'ai',
    source: 'Fake',
    significant: true,
    statement: 'New assumption',
  });
  await assert.rejects(
    bundle.approve(actor, f.projectId, selection, review.token, 'stale'),
    /STALE/,
  );
  assert.equal((await works.projects.run(actor, (c) => works.lockWork(c, scope))).state, 'editing');
  await f.seeds.decide(actor, f.projectId, a.id, {
    expectedVersion: 1,
    decision: 'rejected',
    reason: 'Reject',
  });
  const fresh = await canon.create(actor, f.projectId, f.branchId),
    selected = { ...selection, canonId: fresh.id },
    r = await bundle.preview(actor, f.projectId, selected);
  await works.projects.run(actor, (c) =>
    c.query('UPDATE projects SET version=version+1 WHERE id=$1', [f.projectId]),
  );
  await assert.rejects(
    bundle.approve(actor, f.projectId, selected, r.token, 'changed project'),
    /REVIEW_STALE/,
  );
  const transferReview = await bundle.preview(actor, f.projectId, selected);
  const currentProject = await works.projects.get(actor, f.projectId);
  await works.projects.replaceApprover(
    actor,
    f.projectId,
    other.userId,
    currentProject.version,
    'Transfer before approval',
  );
  const race = await Promise.allSettled([
    bundle.approve(actor, f.projectId, selected, transferReview.token, 'Old approver'),
    works.projects.replaceApprover(
      actor,
      f.projectId,
      actor.userId,
      currentProject.version + 1,
      'Restore approver',
    ),
  ]);
  assert.equal(race[0]!.status, 'rejected');
  assert.equal(race[1]!.status, 'fulfilled');
  assert.equal((await works.projects.run(actor, (c) => works.lockWork(c, scope))).state, 'editing');
  const final = await bundle.preview(actor, f.projectId, selected);
  await bundle.approve(actor, f.projectId, selected, final.token, 'Human review');
  assert.equal(
    (await works.projects.run(actor, (c) => works.lockWork(c, scope))).approved_revision_id,
    revision.id,
  );
  assert.equal((await works.revision(actor, scope, revision.id)).hash, revision.hash);
}
