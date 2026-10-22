import { randomUUID, randomInt } from 'node:crypto';
import { contentHash } from '@vega/domain';
import { IdentityError, type Actor } from '../../identity/service.js';
import { Jobs, type Lease } from './service.js';
export type FailureClass = 'transient' | 'permission' | 'schema' | 'budget' | 'unknown_external';
export function retryDelay(attempt: number, jitter = randomInt(1001)) {
  return Math.min(60000, 500 * 2 ** Math.max(0, attempt - 1)) + jitter;
}
export class JobRecovery {
  constructor(readonly jobs: Jobs) {}
  async fail(actor: Actor, lease: Lease, kind: FailureClass) {
    return this.jobs.projects.run(actor, async (c) => {
      const j = await this.jobs.fenced(c, actor, lease);
      const retry = kind === 'transient' && j.attempt < j.max_attempts;
      const state =
        kind === 'unknown_external' ? 'reconciliation_required' : retry ? 'retry_wait' : 'failed';
      if (!retry) await this.jobs.releaseLocalBudget(c, actor, j);
      await c.query(
        "UPDATE jobs SET state=$2,error_class=$3,next_attempt_at=clock_timestamp()+$4*interval '1 millisecond',lease_until=NULL,version=version+1 WHERE id=$1",
        [j.id, state, kind, retry ? retryDelay(j.attempt) : 0],
      );
      return { state };
    });
  }
  async cancel(actor: Actor, id: string) {
    return this.jobs.projects.run(actor, async (c) => {
      const j = await this.jobs.load(c, actor, id, true);
      if (['completed', 'cancelled', 'cancel_requested', 'failed'].includes(j.state))
        return { id, state: j.state };
      const state = ['running', 'waiting_external', 'reconciliation_required'].includes(j.state)
        ? 'cancel_requested'
        : 'cancelled';
      if (state === 'cancelled') await this.jobs.releaseLocalBudget(c, actor, j);
      await c.query('UPDATE jobs SET state=$2,version=version+1 WHERE id=$1', [id, state]);
      return { id, state };
    });
  }
  async settleCancel(actor: Actor, id: string) {
    return this.jobs.projects.run(actor, async (c) => {
      const j = await this.jobs.load(c, actor, id, true);
      if (j.state !== 'cancel_requested') return { id, state: j.state };
      await this.jobs.releaseLocalBudget(c, actor, j);
      await c.query(
        "UPDATE jobs SET state='cancelled',lease_until=NULL,version=version+1 WHERE id=$1",
        [id],
      );
      return { id, state: 'cancelled' };
    });
  }
  async retry(actor: Actor, id: string) {
    return this.jobs.projects.run(actor, async (c) => {
      const j = await this.jobs.load(c, actor, id, true);
      if (
        !['failed', 'retry_wait'].includes(j.state) ||
        j.error_class !== 'transient' ||
        j.attempt >= j.max_attempts
      )
        throw new IdentityError(409, 'JOB_RETRY_NOT_ALLOWED');
      await c.query(
        "UPDATE jobs SET state='queued',next_attempt_at=clock_timestamp(),version=version+1 WHERE id=$1",
        [id],
      );
      return { id, state: 'queued' };
    });
  }
  async external(actor: Actor, lease: Lease, step: number) {
    return this.jobs.projects.run(actor, async (c) => {
      const j = await this.jobs.fenced(c, actor, lease);
      if (!Number.isInteger(step) || step < 0 || step >= j.input.items.length)
        throw new IdentityError(422, 'JOB_STEP_INVALID');
      const prior = (
        await c.query<{ id: string }>(
          'SELECT id FROM provider_requests WHERE job_id=$1 AND step=$2',
          [j.id, step],
        )
      ).rows[0];
      if (prior) throw new IdentityError(409, 'EXTERNAL_RECONCILIATION_REQUIRED');
      const id = randomUUID();
      await c.query(
        "INSERT INTO provider_requests(id,organization_id,job_id,step,status) VALUES($1,$2,$3,$4,'sent')",
        [id, actor.organizationId, j.id, step],
      );
      await c.query("UPDATE jobs SET state='waiting_external',version=version+1 WHERE id=$1", [
        j.id,
      ]);
      return { id };
    });
  }
  async simulatorSend(actor: Actor, requestId: string) {
    return this.jobs.projects.run(actor, async (c) => {
      const request = (
        await c.query<{ job_id: string }>('SELECT job_id FROM provider_requests WHERE id=$1', [
          requestId,
        ])
      ).rows[0];
      if (!request) throw new IdentityError(404, 'PROVIDER_REQUEST_NOT_FOUND');
      await this.jobs.load(c, actor, request.job_id, true);
      const externalId = 'sim-' + requestId,
        hash = contentHash(requestId);
      await c.query(
        'INSERT INTO provider_simulator_effects(request_id,organization_id,external_id,output_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
        [requestId, actor.organizationId, externalId, hash],
      );
      return { externalId, hash, simulator: true };
    });
  }
  async lateResponse(
    actor: Actor,
    lease: Lease,
    requestId: string,
    response: { externalId: string; hash: string; simulator: boolean },
  ) {
    return this.jobs.projects.run(actor, async (c) => {
      const j = await this.jobs.load(c, actor, lease.id, true);
      const valid =
        j.state === 'waiting_external' &&
        j.lease_owner === lease.workerId &&
        j.fencing_token === lease.token &&
        j.lease_valid;
      await c.query(
        'UPDATE provider_requests SET response=$3,external_id=$4,status=$5 WHERE id=$1 AND job_id=$2',
        [
          requestId,
          j.id,
          JSON.stringify(response),
          response.externalId,
          valid ? 'received' : 'unknown',
        ],
      );
      if (!valid) return { applied: false };
      await c.query("UPDATE jobs SET state='running',version=version+1 WHERE id=$1", [j.id]);
      return { applied: true };
    });
  }
  async recoverExpired(actor: Actor) {
    return this.jobs.projects.run(actor, async (c) => {
      const rows = (
        await c.query<{ id: string }>(
          "SELECT id FROM jobs WHERE organization_id=$1 AND state IN ('waiting_external','cancel_requested') AND lease_until<clock_timestamp() FOR UPDATE SKIP LOCKED LIMIT 100",
          [actor.organizationId],
        )
      ).rows;
      let recovered = 0;
      for (const row of rows) {
        try {
          await this.jobs.load(c, actor, row.id, true);
        } catch (error) {
          if (error instanceof IdentityError && error.status === 403) continue;
          throw error;
        }
        const current = await this.jobs.load(c, actor, row.id, true);
        if (current.state === 'cancel_requested')
          await this.jobs.releaseLocalBudget(c, actor, current);
        await c.query(
          "UPDATE jobs SET state=CASE WHEN state='cancel_requested' THEN 'cancelled' ELSE 'reconciliation_required' END,error_class='unknown_external',version=version+1 WHERE id=$1",
          [row.id],
        );
        recovered++;
      }
      return { recovered };
    });
  }
  async reconcile(actor: Actor, id: string) {
    return this.jobs.projects.run(actor, async (c) => {
      const j = await this.jobs.load(c, actor, id, true);
      if (j.state !== 'reconciliation_required')
        throw new IdentityError(409, 'RECONCILIATION_NOT_REQUIRED');
      const requests = (
        await c.query(
          'SELECT p.id,p.external_id,e.external_id AS known_external FROM provider_requests p LEFT JOIN provider_simulator_effects e ON e.request_id=p.id WHERE p.job_id=$1',
          [id],
        )
      ).rows;
      await c.query("UPDATE jobs SET state='waiting_user',version=version+1 WHERE id=$1", [id]);
      return {
        id,
        state: 'waiting_user',
        requests,
        action: 'review_external_result_no_automatic_recharge',
      };
    });
  }
}
