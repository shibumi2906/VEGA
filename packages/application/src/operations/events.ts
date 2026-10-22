import {
  UnitOfWork,
  pendingEvents,
  type Pool,
  type PoolClient,
  type EventEnvelope,
} from '@vega/persistence';
import type { Actor } from '../identity/service.js';
import { canonicalJson } from '@vega/domain';
export class Events {
  readonly uow: UnitOfWork;
  constructor(pool: Pool) {
    this.uow = new UnitOfWork(pool);
  }
  run<T>(actor: Actor, work: Parameters<UnitOfWork['run']>[1]) {
    return this.uow.run(
      { organizationId: actor.organizationId, actorId: actor.userId },
      work,
    ) as Promise<T>;
  }
  async pending(actor: Actor) {
    return this.uow.run(
      { organizationId: actor.organizationId, actorId: actor.userId },
      pendingEvents,
    );
  }
  async dispatch(actor: Actor, publish: (event: EventEnvelope) => Promise<void>) {
    let published = 0;
    for (const event of await this.pending(actor)) {
      await this.run(actor, (c) =>
        c.query('UPDATE outbox_delivery SET attempts=attempts+1 WHERE event_id=$1', [event.id]),
      );
      await publish(event);
      await this.run(actor, (c) =>
        c.query('UPDATE outbox_delivery SET acknowledged_at=clock_timestamp() WHERE event_id=$1', [
          event.id,
        ]),
      );
      published++;
    }
    return { published };
  }
  async consume(actor: Actor, event: EventEnvelope, consumer = 'license-index') {
    if (
      event.organization_id !== actor.organizationId ||
      event.schema_version !== 1 ||
      (event.type === 'rights.license.created'
        ? event.payload.assetVersionId !== event.aggregate_id
        : event.type === 'works.revision.created'
          ? event.payload.revisionId !== event.aggregate_id
          : true)
    )
      throw new Error('EVENT_INVALID');
    return this.uow.run(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,39))', [
          consumer + ':' + event.organization_id + ':' + event.aggregate_id,
        ]);
        await requireTrustedEvent(c, actor, event);
        if (
          (
            await c.query('SELECT 1 FROM inbox_receipts WHERE consumer=$1 AND event_id=$2', [
              consumer,
              event.id,
            ])
          ).rowCount
        )
          return { outcome: 'duplicate' };
        if (event.type === 'works.revision.created') {
          if (event.aggregate_version !== 1) return { outcome: 'gap' };
          await c.query(
            'INSERT INTO revision_projection(consumer,organization_id,revision_id,canonical_hash,effect_count) VALUES($1,$2,$3,$4,1)',
            [consumer, actor.organizationId, event.aggregate_id, event.payload.hash],
          );
          await c.query(
            'INSERT INTO inbox_receipts(consumer,organization_id,event_id) VALUES($1,$2,$3)',
            [consumer, actor.organizationId, event.id],
          );
          return { outcome: 'applied' };
        }
        const prior =
          (
            await c.query<{ version: number }>(
              'SELECT version FROM license_projection WHERE consumer=$1 AND aggregate_id=$2',
              [consumer, event.aggregate_id],
            )
          ).rows[0]?.version ?? 0;
        if (event.aggregate_version !== prior + 1) return { outcome: 'gap' };
        await c.query(
          'INSERT INTO license_projection(consumer,organization_id,aggregate_id,version,license_id,effect_count) VALUES($1,$2,$3,$4,$5,1) ON CONFLICT(consumer,organization_id,aggregate_id) DO UPDATE SET version=EXCLUDED.version,license_id=EXCLUDED.license_id,effect_count=license_projection.effect_count+1',
          [
            consumer,
            actor.organizationId,
            event.aggregate_id,
            event.aggregate_version,
            event.payload.licenseId,
          ],
        );
        await c.query(
          'INSERT INTO inbox_receipts(consumer,organization_id,event_id) VALUES($1,$2,$3)',
          [consumer, actor.organizationId, event.id],
        );
        return { outcome: 'applied' };
      },
    );
  }
  async metrics(actor: Actor) {
    return this.run(
      actor,
      async (c) =>
        (
          await c.query(
            'SELECT count(*)::int AS pending,coalesce(sum(attempts),0)::int AS attempts,extract(epoch from max(clock_timestamp()-e.occurred_at)) AS oldest_seconds FROM outbox_delivery d JOIN outbox_events e ON e.id=d.event_id WHERE d.acknowledged_at IS NULL',
          )
        ).rows[0],
    );
  }
}

export async function requireTrustedEvent(c: PoolClient, actor: Actor, event: EventEnvelope) {
  if (
    event.organization_id !== actor.organizationId ||
    event.schema_version !== 1 ||
    (event.type === 'works.revision.created'
      ? event.payload.revisionId !== event.aggregate_id
      : event.type === 'rights.license.created'
        ? event.payload.assetVersionId !== event.aggregate_id
        : true)
  )
    throw new Error('EVENT_INVALID');
  const actual = (
    await c.query<EventEnvelope>('SELECT * FROM outbox_events WHERE id=$1', [event.id])
  ).rows[0];
  if (
    !actual ||
    actual.aggregate_id !== event.aggregate_id ||
    actual.aggregate_version !== event.aggregate_version ||
    actual.type !== event.type ||
    actual.schema_version !== event.schema_version ||
    actual.organization_id !== event.organization_id ||
    actual.actor_id !== event.actor_id ||
    actual.correlation_id !== event.correlation_id ||
    actual.causation_id !== event.causation_id ||
    actual.occurred_at.getTime() !== new Date(event.occurred_at).getTime() ||
    canonicalJson(actual.payload) !== canonicalJson(event.payload)
  )
    throw new Error('EVENT_INVALID');
  return actual;
}
