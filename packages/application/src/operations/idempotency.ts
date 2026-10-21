import { randomUUID } from 'node:crypto';
import { UnitOfWork, type Pool } from '@vega/persistence';
import { canonicalJson, contentHash } from '@vega/domain';
import { IdentityError, type Actor } from '../identity/service.js';
export class Idempotency {
  readonly uow: UnitOfWork;
  constructor(pool: Pool) {
    this.uow = new UnitOfWork(pool);
  }
  async execute(
    actor: Actor,
    scope: string,
    key: string,
    request: unknown,
    work: () => Promise<unknown>,
  ) {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(key))
      throw new IdentityError(422, 'IDEMPOTENCY_KEY_INVALID');
    const hash = contentHash(canonicalJson(request));
    return this.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        const lock = await c.query<{ locked: boolean }>(
          'SELECT pg_try_advisory_xact_lock(hashtextextended($1,40)) AS locked',
          [actor.organizationId + ':' + actor.userId + ':' + scope + ':' + key],
        );
        if (!lock.rows[0]!.locked) throw new IdentityError(409, 'IDEMPOTENCY_IN_PROGRESS');
        const prior = (
          await c.query<{
            request_hash: string;
            operation_id: string;
            state: string;
            result: unknown;
            empty_result: boolean;
            expires_at: Date;
            expired: boolean;
          }>(
            'SELECT *,expires_at<=clock_timestamp() AS expired FROM idempotency_records WHERE organization_id=$1 AND actor_id=$2 AND scope=$3 AND key=$4',
            [actor.organizationId, actor.userId, scope, key],
          )
        ).rows[0];
        if (prior) {
          if (prior.request_hash !== hash)
            throw new IdentityError(409, 'IDEMPOTENCY_BODY_CONFLICT');
          if (prior.expired) throw new IdentityError(410, 'IDEMPOTENCY_KEY_EXPIRED');
          if (prior.state !== 'completed') throw new IdentityError(409, 'IDEMPOTENCY_IN_PROGRESS');
          return {
            result: prior.empty_result ? undefined : prior.result,
            operationId: prior.operation_id,
          };
        }
        const operationId = randomUUID();
        await c.query(
          'INSERT INTO business_operations(id,organization_id,actor_id,scope) VALUES($1,$2,$3,$4)',
          [operationId, actor.organizationId, actor.userId, scope],
        );
        await c.query(
          "INSERT INTO idempotency_records(organization_id,actor_id,scope,key,request_hash,operation_id,state,expires_at) VALUES($1,$2,$3,$4,$5,$6,'processing',clock_timestamp()+interval '7 days')",
          [actor.organizationId, actor.userId, scope, key, hash, operationId],
        );
        const result = await work();
        await c.query(
          "UPDATE idempotency_records SET state='completed',result=$5,empty_result=$6,http_status=$7 WHERE organization_id=$1 AND actor_id=$2 AND scope=$3 AND key=$4",
          [
            actor.organizationId,
            actor.userId,
            scope,
            key,
            result === undefined ? null : JSON.stringify(result),
            result === undefined,
            result === undefined ? 204 : 200,
          ],
        );
        return { result, operationId };
      },
    );
  }
}
