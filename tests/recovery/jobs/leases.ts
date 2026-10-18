import { handleSafeJob } from '../../../apps/worker/dist/index.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import {
  Jobs,
  Projects,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
export async function jobFixture(pool: Pool, identity: IdentityService, actor: Actor) {
  const projects = new Projects(pool, identity),
    jobs = new Jobs(projects);
  const project = await projects.create(actor, {
    name: 'Jobs fixture',
    approverUserId: actor.userId,
    rightsHolder: { kind: 'person', name: 'Synthetic' },
  });
  await projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.write','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, project.id],
    ),
  );
  return { jobs, projectId: project.id };
}
export async function verifyLeases(pool: Pool, identity: IdentityService, actor: Actor) {
  const f = await jobFixture(pool, identity, actor);
  const created = await f.jobs.create(actor, f.projectId, ['first', 'second']);
  const claims = await Promise.all([
    f.jobs.claim(actor, randomUUID(), 200),
    f.jobs.claim(actor, randomUUID(), 200),
  ]);
  assert.equal(claims.filter(Boolean).length, 1);
  const first = claims.find(Boolean)!;
  assert.equal(first.id, created.id);
  const lease = { id: first.id, workerId: first.lease_owner!, token: first.fencing_token };
  await f.jobs.step(actor, lease, 0);
  await delay(250);
  const taken = await f.jobs.claim(actor, randomUUID());
  assert.ok(taken);
  assert.notEqual(taken.fencing_token, first.fencing_token);
  await assert.rejects(f.jobs.complete(actor, lease), /STALE_JOB_LEASE/);
  const next = { id: taken.id, workerId: taken.lease_owner!, token: taken.fencing_token };
  await assert.rejects(
    f.jobs.projects.run(actor, (c) =>
      c.query(
        'INSERT INTO job_steps(organization_id,job_id,step,input_hash,output_hash,checkpoint,fencing_token) VALUES($1,$2,1,$3,$3,$4,$5)',
        [actor.organizationId, lease.id, '0'.repeat(64), '{}', lease.token],
      ),
    ),
    /STALE_JOB_FENCE/,
  );
  await f.jobs.step(actor, next, 0);
  await handleSafeJob(f.jobs, actor, taken);
  const result = await new Jobs(f.jobs.projects).get(actor, created.id);
  assert.equal(result.state, 'completed');
  assert.equal(result.steps.length, 2);
  await assert.rejects(f.jobs.complete(actor, next), /STALE_JOB_LEASE/);
}
