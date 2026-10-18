import { AsyncLocalStorage } from 'node:async_hooks';
import { currentOperation } from '@vega/observability';
import type { Pool, PoolClient } from 'pg';

export interface TransactionContext {
  organizationId: string;
  actorId: string;
}

const activeTransaction = new AsyncLocalStorage<{
  pool: Pool;
  context: TransactionContext;
  client: PoolClient;
}>();

export class UnitOfWork {
  constructor(private readonly pool: Pool) {}

  async atomic<T>(
    context: TransactionContext,
    work: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    return this.run(context, (client) =>
      activeTransaction.run({ pool: this.pool, context, client }, () => work(client)),
    );
  }
  async run<T>(context: TransactionContext, work: (client: PoolClient) => Promise<T>): Promise<T> {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuid.test(context.organizationId) || !uuid.test(context.actorId)) {
      throw new Error('Transaction requires a trusted UUID organization/actor context');
    }
    const active = activeTransaction.getStore();
    if (
      active &&
      active.pool === this.pool &&
      active.context.organizationId === context.organizationId &&
      active.context.actorId === context.actorId
    )
      return work(active.client);
    return await withTransaction(this.pool, async (client) => {
      await client.query(
        "SELECT set_config('vega.organization_id', $1, true), set_config('vega.actor_id', $2, true)",
        [context.organizationId, context.actorId],
      );
      return await work(client);
    });
  }
}

/** Identity/bootstrap transaction before a company/actor context has been established. */
export async function withTransaction<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let discard: Error | undefined;
  const onConnectionError = (error: Error) => {
    discard = error;
  };
  client.on('error', onConnectionError);
  try {
    await client.query('BEGIN');
    const operation = currentOperation();
    if (operation)
      await client.query("SELECT set_config('vega.correlation_id',$1,true)", [
        operation.correlationId,
      ]);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      discard = new Error('Transaction rollback failed; discard connection', {
        cause: rollbackError,
      });
      throw new AggregateError([error, rollbackError], 'Operation and rollback failed', {
        cause: rollbackError,
      });
    }
    throw error;
  } finally {
    if (discard) {
      // A terminated socket may emit a late error before its end event.
      client.once('end', () => client.off('error', onConnectionError));
    } else {
      client.off('error', onConnectionError);
    }
    client.release(discard);
  }
}
