import { UnitOfWork, type Pool } from '@vega/persistence';
import { AccessService } from '../access/service.js';
import type { Actor, IdentityService } from '../identity/service.js';
export class Operations {
  constructor(
    private readonly pool: Pool,
    private readonly identity: IdentityService,
  ) {}
  async audit(actor: Actor, query: { targetId?: string; after?: string; before?: string }) {
    return await new UnitOfWork(this.pool).run(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (client) => {
        await this.identity.requireAdministrator(actor, client);
        await new AccessService(this.pool, this.identity).require(
          client,
          { kind: 'user', id: actor.userId, organizationId: actor.organizationId },
          'audit.read',
          { organizationId: actor.organizationId },
        );
        const after = query.after ? new Date(query.after) : null,
          before = query.before ? new Date(query.before) : null;
        return {
          items: (
            await client.query(
              `SELECT id,principal_kind,principal_id,action,target_kind,target_id,outcome,correlation_id,created_at FROM audit_events WHERE organization_id=$1 AND ($2::uuid IS NULL OR target_id=$2) AND created_at >= coalesce($3::timestamptz,clock_timestamp()-interval '24 hours') AND created_at <= coalesce($4::timestamptz,clock_timestamp()) ORDER BY created_at DESC,id LIMIT 200`,
              [actor.organizationId, query.targetId ?? null, after, before],
            )
          ).rows,
        };
      },
    );
  }
  async mayRead(actor: Actor): Promise<void> {
    await this.audit(actor, {});
  }
}
