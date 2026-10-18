import type { PoolClient } from 'pg';
export interface EventEnvelope {
  id: string;
  organization_id: string;
  aggregate_id: string;
  aggregate_version: number;
  type: 'rights.license.created';
  schema_version: 1;
  occurred_at: Date;
  correlation_id: string;
  causation_id: string | null;
  actor_id: string;
  payload: { licenseId: string; assetVersionId: string };
}
export async function pendingEvents(c: PoolClient) {
  return (
    await c.query<EventEnvelope>(
      'SELECT e.* FROM outbox_events e JOIN outbox_delivery d ON d.event_id=e.id WHERE d.acknowledged_at IS NULL ORDER BY e.aggregate_id,e.aggregate_version LIMIT 100',
    )
  ).rows;
}
