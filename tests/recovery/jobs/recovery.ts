import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import {
  JobRecovery,
  retryDelay,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { jobFixture } from './leases.js';
export async function verifyRecovery(pool: Pool, identity: IdentityService, actor: Actor) {
  const f = await jobFixture(pool, identity, actor),
    recovery = new JobRecovery(f.jobs);
  const created = await f.jobs.create(actor, f.projectId, ['external']);
  const j = (await f.jobs.claim(actor, randomUUID(), 100))!;
  assert.equal(j.id, created.id);
  const lease = { id: j.id, workerId: j.lease_owner!, token: j.fencing_token };
  const request = await recovery.external(actor, lease, 0);
  await recovery.simulatorSend(actor, request.id);
  await delay(150);
  await recovery.recoverExpired(actor);
  assert.equal((await f.jobs.get(actor, j.id)).state, 'reconciliation_required');
  assert.equal(await f.jobs.claim(actor, randomUUID()), null);
  await assert.rejects(recovery.retry(actor, j.id), /JOB_RETRY_NOT_ALLOWED/);
  const response = await recovery.simulatorSend(actor, request.id);
  assert.equal((await recovery.lateResponse(actor, lease, request.id, response)).applied, false);
  assert.equal((await recovery.reconcile(actor, j.id)).state, 'waiting_user');
  const cancel = await f.jobs.create(actor, f.projectId, ['cancel']);
  const running = (await f.jobs.claim(actor, randomUUID()))!;
  assert.equal(running.id, cancel.id);
  const l = { id: running.id, workerId: running.lease_owner!, token: running.fencing_token };
  await recovery.cancel(actor, cancel.id);
  assert.equal((await recovery.cancel(actor, cancel.id)).state, 'cancel_requested');
  await assert.rejects(f.jobs.step(actor, l, 0), /STALE_JOB_LEASE/);
  assert.equal((await recovery.settleCancel(actor, cancel.id)).state, 'cancelled');
  await assert.rejects(f.jobs.complete(actor, l));
  const fail = await f.jobs.create(actor, f.projectId, ['retry']);
  const failed = (await f.jobs.claim(actor, randomUUID()))!;
  assert.equal(failed.id, fail.id);
  assert.equal(
    (
      await recovery.fail(
        actor,
        { id: failed.id, workerId: failed.lease_owner!, token: failed.fencing_token },
        'permission',
      )
    ).state,
    'failed',
  );
  await assert.rejects(recovery.retry(actor, failed.id), /JOB_RETRY_NOT_ALLOWED/);
  assert.equal(retryDelay(2, 0), 1000);
  const transient = await f.jobs.create(actor, f.projectId, ['bounded retry']);
  for (let i = 0; i < 3; i++) {
    const claimed = (await f.jobs.claim(actor, randomUUID()))!;
    assert.equal(claimed.id, transient.id);
    const failed = await recovery.fail(
      actor,
      { id: claimed.id, workerId: claimed.lease_owner!, token: claimed.fencing_token },
      'transient',
    );
    assert.equal(failed.state, i < 2 ? 'retry_wait' : 'failed');
    if (i < 2) assert.equal((await recovery.retry(actor, claimed.id)).state, 'queued');
  }
  await assert.rejects(recovery.retry(actor, transient.id), /JOB_RETRY_NOT_ALLOWED/);
  const before = await f.jobs.create(actor, f.projectId, ['before external call']);
  const beforeJob = (await f.jobs.claim(actor, randomUUID(), 100))!;
  assert.equal(beforeJob.id, before.id);
  const beforeLease = {
    id: beforeJob.id,
    workerId: beforeJob.lease_owner!,
    token: beforeJob.fencing_token,
  };
  const beforeRequest = await recovery.external(actor, beforeLease, 0);
  await delay(150);
  await recovery.recoverExpired(actor);
  assert.equal((await f.jobs.get(actor, before.id)).state, 'reconciliation_required');
  const noCharge = await f.jobs.projects.run(actor, (c) =>
    c.query('SELECT count(*)::int AS n FROM provider_simulator_effects WHERE request_id=$1', [
      beforeRequest.id,
    ]),
  );
  assert.equal(noCharge.rows[0].n, 0);
  const after = await f.jobs.create(actor, f.projectId, ['after persisted external response']);
  const afterJob = (await f.jobs.claim(actor, randomUUID()))!;
  assert.equal(afterJob.id, after.id);
  const afterLease = {
    id: after.id,
    workerId: afterJob.lease_owner!,
    token: afterJob.fencing_token,
  };
  const afterRequest = await recovery.external(actor, afterLease, 0),
    answer = await recovery.simulatorSend(actor, afterRequest.id);
  assert.equal(
    (await recovery.lateResponse(actor, afterLease, afterRequest.id, answer)).applied,
    true,
  );
  await f.jobs.projects.run(actor, (c) =>
    c.query("UPDATE jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1", [
      after.id,
    ]),
  );
  const restarted = (await f.jobs.claim(actor, randomUUID()))!;
  assert.equal(restarted.id, after.id);
  const restartedLease = {
    id: restarted.id,
    workerId: restarted.lease_owner!,
    token: restarted.fencing_token,
  };
  assert.equal((await f.jobs.get(actor, after.id)).providerRequests[0]!.status, 'received');
  await assert.rejects(
    recovery.external(actor, restartedLease, 0),
    /EXTERNAL_RECONCILIATION_REQUIRED/,
  );
  await recovery.fail(actor, restartedLease, 'unknown_external');
  const oneCharge = await f.jobs.projects.run(actor, (c) =>
    c.query('SELECT count(*)::int AS n FROM provider_simulator_effects WHERE request_id=$1', [
      afterRequest.id,
    ]),
  );
  assert.equal(oneCharge.rows[0].n, 1);
}
