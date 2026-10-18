import assert from 'node:assert/strict';
import {
  Seeds,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { jobFixture } from '../../recovery/jobs/leases.js';
export async function verifySeeds(pool: Pool, identity: IdentityService, actor: Actor) {
  const f = await jobFixture(pool, identity, actor),
    seeds = new Seeds(f.jobs.projects);
  const created = await seeds.create(actor, f.projectId, { synopsis: 'A synopsis only' });
  const proposal = await seeds.propose(actor, f.projectId, {
    seedId: created.id,
    origin: 'ai',
    source: 'Explicit simulator proposal',
    significant: true,
    statement: 'Maybe the hero is 20',
  });
  await seeds.decide(actor, f.projectId, proposal.id, {
    expectedVersion: 1,
    decision: 'changed',
    statement: 'Hero is 24',
    reason: 'User correction',
  });
  await assert.rejects(
    seeds.decide(actor, f.projectId, proposal.id, {
      expectedVersion: 1,
      decision: 'accepted',
      reason: 'Stale',
    }),
    /ASSUMPTION_VERSION_CONFLICT/,
  );
  await seeds.decide(actor, f.projectId, proposal.id, {
    expectedVersion: 2,
    decision: 'accepted',
    reason: 'User accepted',
  });
  const view = await seeds.list(actor, f.projectId);
  assert.equal(view.seeds[0]!.data.origin, 'user');
  assert.equal(view.assumptions[0]!.origin, 'ai');
  assert.equal(view.assumptions[0]!.decision, 'accepted');
  assert.equal(
    (
      await f.jobs.projects.run(actor, (c) =>
        c.query('SELECT * FROM assumption_versions WHERE assumption_id=$1', [proposal.id]),
      )
    ).rowCount,
    3,
  );
  return { ...f, seeds, seedId: created.id };
}
