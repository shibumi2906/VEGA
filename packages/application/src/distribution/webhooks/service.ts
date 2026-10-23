import { createHash, randomUUID } from 'node:crypto';
import { canonicalJson } from '@vega/domain';
import type { PoolClient } from '@vega/persistence';
import { IdentityError, type Actor } from '../../identity/service.js';
import type { Distribution } from '../service.js';
import {
  sendWebhook,
  webhookSignature,
  webhookTarget,
  type WebhookNetworkPolicy,
} from './security.js';
export interface WebhookKey {
  version: number;
  secret: string;
}
export interface WebhookConfiguration {
  network: WebhookNetworkPolicy;
  keys: Readonly<Record<string, WebhookKey>>;
}
export function webhookConfiguration(): WebhookConfiguration {
  let keys: Record<string, WebhookKey>;
  try {
    keys = JSON.parse(process.env.VEGA_WEBHOOK_KEYS_JSON ?? '{}') as Record<string, WebhookKey>;
    if (!keys || typeof keys !== 'object' || Array.isArray(keys)) throw new Error();
    for (const [ref, key] of Object.entries(keys)) {
      if (
        !/^webhook\.[a-zA-Z0-9_-]{1,80}$/.test(ref) ||
        !key ||
        !Number.isInteger(key.version) ||
        key.version < 1 ||
        !/^[a-f0-9]{64}$/.test(key.secret)
      )
        throw new Error();
    }
  } catch {
    // JSON parser diagnostics may contain secret fragments; never propagate them.
    throw new Error('WEBHOOK_CONFIGURATION_INVALID');
  }
  return {
    network: {
      allowedHosts: (process.env.VEGA_WEBHOOK_ALLOWED_HOSTS ?? '')
        .split(',')
        .map((host) => host.trim().toLowerCase())
        .filter(Boolean),
    },
    keys,
  };
}
export async function enqueueDistributionWebhook(
  c: PoolClient,
  actor: Actor,
  projectId: string,
  operationId: string,
  state: string,
) {
  if (!['published', 'recalled', 'unknown'].includes(state)) return;
  const subscriptions = (
    await c.query<{ id: string }>(
      'SELECT id FROM webhook_subscriptions WHERE organization_id=$1 AND project_id=$2 AND event_type=$3 AND enabled',
      [actor.organizationId, projectId, 'distribution.' + state],
    )
  ).rows;
  // Stable business event identity, not a retry identity. Repeated reconcile/recall is deduplicated.
  for (const s of subscriptions) {
    const hex = createHash('sha256')
      .update(actor.organizationId + ':' + operationId + ':' + state)
      .digest('hex')
      .slice(0, 32);
    const eventId = [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20),
    ].join('-');
    await c.query(
      'INSERT INTO webhook_deliveries(id,organization_id,project_id,subscription_id,event_id,payload) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(subscription_id,event_id) DO NOTHING',
      [
        randomUUID(),
        actor.organizationId,
        projectId,
        s.id,
        eventId,
        JSON.stringify({
          version: 1,
          eventId,
          type: 'distribution.' + state,
          projectId,
          operationId,
        }),
      ],
    );
  }
}
interface Delivery {
  id: string;
  project_id: string;
  subscription_id: string;
  event_id: string;
  payload: unknown;
  attempts: number;
  lease_token: string;
  endpoint: string;
  key_ref: string;
  key_version: number;
  enabled: boolean;
}
export class Webhooks {
  constructor(
    readonly distribution: Distribution,
    readonly config: WebhookConfiguration = webhookConfiguration(),
  ) {}
  get projects() {
    return this.distribution.projects;
  }
  key(ref: string, version: number) {
    const k = this.config.keys[ref];
    if (!k || k.version !== version || !/^[a-f0-9]{64}$/.test(k.secret))
      throw new IdentityError(409, 'WEBHOOK_KEY_UNAVAILABLE');
    return k;
  }
  async subscribe(
    actor: Actor,
    projectId: string,
    input: { endpoint: string; eventType: string; keyRef: string },
  ) {
    if (
      !['distribution.published', 'distribution.recalled', 'distribution.unknown'].includes(
        input.eventType,
      ) ||
      !/^webhook\.[a-zA-Z0-9_-]{1,80}$/.test(input.keyRef)
    )
      throw new IdentityError(422, 'WEBHOOK_INPUT_INVALID');
    const key = this.config.keys[input.keyRef];
    if (!key) throw new IdentityError(409, 'WEBHOOK_KEY_UNAVAILABLE');
    this.key(input.keyRef, key.version);
    // Authorization precedes DNS or any other network operation.
    await this.projects.run(actor, async (c) => {
      await this.projects.requireApprover(c, actor, projectId);
      await this.projects.identity.requireRecentMfa(actor, c);
    });
    try {
      await webhookTarget(input.endpoint, this.config.network);
    } catch {
      throw new IdentityError(422, 'WEBHOOK_ENDPOINT_DENIED');
    }
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.requireApprover(c, actor, projectId);
        await this.projects.loadActive(c, actor, projectId, 'works.export');
        const id = randomUUID();
        await c.query(
          'INSERT INTO webhook_subscriptions(id,organization_id,project_id,endpoint,event_type,key_ref,key_version,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
          [
            id,
            actor.organizationId,
            projectId,
            input.endpoint,
            input.eventType,
            input.keyRef,
            key.version,
            actor.userId,
          ],
        );
        return { id, keyVersion: key.version };
      },
    );
  }
  async configure(actor: Actor, projectId: string, id: string, keyRef: string, enabled: boolean) {
    const key = this.config.keys[keyRef];
    if (!key) throw new IdentityError(409, 'WEBHOOK_KEY_UNAVAILABLE');
    this.key(keyRef, key.version);
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.requireApprover(c, actor, projectId);
        await this.projects.identity.requireRecentMfa(actor, c);
        const r = await c.query(
          'UPDATE webhook_subscriptions SET key_ref=$4,key_version=$5,enabled=$6 WHERE organization_id=$1 AND project_id=$2 AND id=$3 RETURNING id,key_version,enabled',
          [actor.organizationId, projectId, id, keyRef, key.version, enabled],
        );
        if (!r.rowCount) throw new IdentityError(404, 'WEBHOOK_NOT_FOUND');
        return r.rows[0];
      },
    );
  }
  list(actor: Actor, projectId: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.requireApprover(c, actor, projectId);
      return {
        subscriptions: (
          await c.query(
            'SELECT id,endpoint,event_type,key_version,enabled FROM webhook_subscriptions WHERE organization_id=$1 AND project_id=$2 ORDER BY created_at DESC LIMIT 100',
            [actor.organizationId, projectId],
          )
        ).rows,
        deliveries: (
          await c.query(
            'SELECT id,subscription_id,event_id,state,attempts,next_attempt_at,last_error FROM webhook_deliveries WHERE organization_id=$1 AND project_id=$2 ORDER BY created_at DESC LIMIT 100',
            [actor.organizationId, projectId],
          )
        ).rows,
      };
    });
  }
  async dispatchOne(actor: Actor, projectId: string) {
    const row = await this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.requireApprover(c, actor, projectId);
        await this.projects.loadActive(c, actor, projectId, 'works.export');
        const r = (
          await c.query<Delivery>(
            "SELECT d.*,s.endpoint,s.key_ref,s.key_version,s.enabled FROM webhook_deliveries d JOIN webhook_subscriptions s ON s.id=d.subscription_id WHERE d.organization_id=$1 AND d.project_id=$2 AND (d.state IN ('pending','retry') AND d.next_attempt_at<=now() OR d.state='sending' AND d.lease_until<now()) ORDER BY d.next_attempt_at,d.id FOR UPDATE OF d SKIP LOCKED LIMIT 1",
            [actor.organizationId, projectId],
          )
        ).rows[0];
        if (!r) return null;
        if (!r.enabled || r.attempts >= 5) {
          await c.query('UPDATE webhook_deliveries SET state=$2 WHERE id=$1', [
            r.id,
            r.enabled ? 'dlq' : 'cancelled',
          ]);
          return null;
        }
        const operationId = (r.payload as { operationId: string }).operationId;
        try {
          await this.distribution.load(c, actor, projectId, operationId);
        } catch (e) {
          if (!(e instanceof IdentityError && [403, 404, 409].includes(e.status))) throw e;
          await c.query(
            "UPDATE webhook_deliveries SET state='cancelled',last_error='access_revoked' WHERE id=$1",
            [r.id],
          );
          return null;
        }
        r.lease_token = randomUUID();
        r.attempts++;
        await c.query(
          "UPDATE webhook_deliveries SET state='sending',attempts=$2,lease_token=$3,lease_until=now()+interval '30 seconds' WHERE id=$1",
          [r.id, r.attempts, r.lease_token],
        );
        return r;
      },
    );
    if (!row) return null;
    let success = false;
    try {
      const key = this.key(row.key_ref, row.key_version),
        body = canonicalJson(row.payload),
        timestamp = String(Math.floor(Date.now() / 1000));
      await sendWebhook(row.endpoint, this.config.network, body, {
        'x-vega-event-id': row.event_id,
        'x-vega-key-version': String(key.version),
        'x-vega-timestamp': timestamp,
        'x-vega-signature': 'sha256=' + webhookSignature(key.secret, timestamp, row.event_id, body),
      });
      success = true;
    } catch {
      /* Only an error class is retained; neither response, credentials nor content. */
    }
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        const state = success ? 'delivered' : row.attempts >= 5 ? 'dlq' : 'retry';
        const r = await c.query(
          "UPDATE webhook_deliveries SET state=$3,last_error=$4,lease_until=NULL,next_attempt_at=now()+make_interval(secs=>$5),delivered_at=CASE WHEN $3='delivered' THEN now() ELSE NULL END WHERE id=$1 AND organization_id=$6 AND lease_token=$2 AND state='sending' RETURNING id,state,attempts",
          [
            row.id,
            row.lease_token,
            state,
            success ? null : 'delivery_failed',
            Math.min(3600, 30 * 2 ** (row.attempts - 1)),
            actor.organizationId,
          ],
        );
        if (!r.rowCount) throw new IdentityError(409, 'WEBHOOK_LEASE_LOST');
        return r.rows[0];
      },
    );
  }
}
