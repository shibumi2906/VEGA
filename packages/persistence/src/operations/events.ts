import type { PoolClient } from 'pg';
interface EventBase {
  id: string;
  organization_id: string;
  aggregate_id: string;
  aggregate_version: number;
  schema_version: 1;
  occurred_at: Date;
  correlation_id: string;
  causation_id: string | null;
  actor_id: string;
}
export type LicenseEvent = EventBase & {
  type: 'rights.license.created';
  payload: { licenseId: string; assetVersionId: string };
};
export type RevisionEvent = EventBase & {
  type: 'works.revision.created';
  payload: {
    revisionId: string;
    hash: string;
    documentId: string;
    epoch: string;
    sequence: number;
  };
};
export type EventEnvelope = LicenseEvent | RevisionEvent;
export async function pendingEvents(c: PoolClient) {
  return (
    await c.query<EventEnvelope>(
      'SELECT e.* FROM outbox_events e JOIN outbox_delivery d ON d.event_id=e.id WHERE d.acknowledged_at IS NULL ORDER BY e.aggregate_id,e.aggregate_version LIMIT 100',
    )
  ).rows;
}
