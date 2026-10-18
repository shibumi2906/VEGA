import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  Works,
  Projects,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { WorksRepository, type Pool } from '../../../packages/persistence/src/index.js';
export async function verifyLifecycle(
  pool: Pool,
  owner: Pool,
  identity: IdentityService,
  actor: Actor,
  other: Actor,
) {
  const projects = new Projects(pool, identity),
    works = new Works(pool, identity);
  const p = await projects.create(actor, {
    name: 'Lifecycle',
    approverUserId: actor.userId,
    rightsHolder: { kind: 'person', name: 'Synthetic' },
  });
  const scope = await projects.run(actor, (c) =>
    new WorksRepository().create(c, actor.organizationId, p.id, 'Lifecycle'),
  );
  await projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.write','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, p.id],
    ),
  );
  const source = await works.save(actor, scope, null, [
    { id: randomUUID(), parentId: null, kind: 'root', position: 0, data: {} },
  ]);
  const change = (
    to: Parameters<Works['lifecycle']>[2]['to'],
    version: number,
    a = actor,
    hash = source.hash,
  ) =>
    works.lifecycle(a, scope, {
      to,
      expectedVersion: version,
      revisionId: source.id,
      hash,
      reason: 'Synthetic decision',
    });
  await assert.rejects(change('released', 1), /WORK_TRANSITION_INVALID/);
  await change('editing', 1);
  await assert.rejects(change('approved', 1), /WORK_VERSION_CONFLICT/);
  await assert.rejects(change('approved', 2, actor, '0'.repeat(64)), /REVISION_HASH_CONFLICT/);
  await assert.rejects(change('approved', 2, other));
  await owner.query("UPDATE users SET state='blocked' WHERE id=$1", [actor.userId]);
  try {
    await assert.rejects(change('approved', 2), /APPROVER_REQUIRED_OR_PAUSED/);
  } finally {
    await owner.query("UPDATE users SET state='active' WHERE id=$1", [actor.userId]);
  }
  await change('approved', 2);
  await assert.rejects(
    works.save(actor, scope, source.id, { restore: source.id }),
    /NEW_DRAFT_REQUIRED/,
  );
  await change('release_preparation', 3);
  await change('released', 4);
  const released = await works.revision(actor, scope, source.id);
  const draft = await change('working', 5);
  assert.notEqual(draft.revisionId, source.id);
  assert.deepEqual(await works.revision(actor, scope, source.id), released);
  const input = {
    expectedVersion: 6,
    revisionId: draft.revisionId,
    hash: draft.hash,
    reason: 'Synthetic second cycle',
  };
  await works.lifecycle(actor, scope, { ...input, to: 'editing' });
  await works.lifecycle(actor, scope, { ...input, expectedVersion: 7, to: 'approved' });
  await works.lifecycle(actor, scope, { ...input, expectedVersion: 8, to: 'release_preparation' });
  await works.lifecycle(actor, scope, { ...input, expectedVersion: 9, to: 'released' });
  await works.lifecycle(actor, scope, { ...input, expectedVersion: 10, to: 'archived' });
  const restored = await works.lifecycle(actor, scope, {
    ...input,
    expectedVersion: 11,
    to: 'working',
  });
  assert.notEqual(restored.revisionId, draft.revisionId);
  const decisions = await projects.run(actor, (c) =>
    c.query('SELECT * FROM work_decisions WHERE work_id=$1 ORDER BY version', [scope.workId]),
  );
  assert.equal(decisions.rowCount, 11);
  assert.equal(decisions.rows.at(-1).from_state, 'archived');
  assert.deepEqual(await works.revision(actor, scope, source.id), released);
}
