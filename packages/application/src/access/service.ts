import { randomUUID } from 'node:crypto';
import {
  actions,
  allowed,
  type Action,
  type Grant,
  type Principal,
  type Scope,
} from '@vega/domain';
import { UnitOfWork, type Pool, type PoolClient } from '@vega/persistence';
import { IdentityError, type Actor, type IdentityService } from '../identity/service.js';

export class AccessService {
  private readonly uow: UnitOfWork;
  constructor(
    pool: Pool,
    private readonly identity: IdentityService,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.uow = new UnitOfWork(pool);
  }
  async grants(
    client: PoolClient,
    principal: Principal,
    target?: Scope,
    action?: string,
  ): Promise<Grant[]> {
    const scoped = target !== undefined && action !== undefined;
    const rows = await client.query<{
      principal_kind: 'user' | 'service';
      principal_id: string;
      action: Action;
      effect: 'allow' | 'deny';
      organization_id: string;
      project_id: string | null;
      work_id: string | null;
      module: string | null;
      expires_at: Date | null;
    }>(
      'SELECT * FROM access_grants WHERE organization_id=$1 AND principal_kind=$2 AND principal_id=$3' +
        (scoped
          ? ' AND action=$4 AND (project_id IS NULL OR project_id::text=$5) AND (work_id IS NULL OR work_id::text=$6) AND (module IS NULL OR module=$7)'
          : ''),
      scoped
        ? [
            principal.organizationId,
            principal.kind,
            principal.id,
            action,
            target.projectId ?? null,
            target.workId ?? null,
            target.module ?? null,
          ]
        : [principal.organizationId, principal.kind, principal.id],
    );
    return rows.rows.map((row) => ({
      principalKind: row.principal_kind,
      principalId: row.principal_id,
      action: row.action,
      effect: row.effect,
      scope: {
        organizationId: row.organization_id,
        ...(row.project_id ? { projectId: row.project_id } : {}),
        ...(row.work_id ? { workId: row.work_id } : {}),
        ...(row.module ? { module: row.module } : {}),
      },
      expiresAt: row.expires_at,
    }));
  }
  async require(
    client: PoolClient,
    principal: Principal,
    action: string,
    target: Scope,
  ): Promise<void> {
    if (!(await this.permits(client, principal, action, target)))
      throw new IdentityError(403, 'ACCESS_DENIED');
  }
  async permits(client: PoolClient, principal: Principal, action: string, target: Scope) {
    if (
      this.identity.config.localWorkspace &&
      principal.kind === 'user' &&
      principal.organizationId === target.organizationId &&
      (actions as readonly string[]).includes(action)
    ) {
      const membership = await client.query(
        "SELECT 1 FROM memberships m JOIN users u ON u.id=m.user_id AND u.organization_id=m.organization_id WHERE m.organization_id=$1 AND m.user_id=$2 AND m.state='active' AND u.state='active'",
        [principal.organizationId, principal.id],
      );
      return !!membership.rowCount;
    }
    return allowed(
      principal,
      action,
      target,
      await this.grants(client, principal, target, action),
      this.now(),
    );
  }
  async check(principal: Principal, action: string, target: Scope): Promise<boolean> {
    return await this.uow.run(
      { organizationId: principal.organizationId, actorId: principal.id },
      (client) => this.permits(client, principal, action, target),
    );
  }
  async create(
    actor: Actor,
    grant: Omit<Grant, 'scope'> & { scope: Omit<Scope, 'organizationId'> },
  ): Promise<{ id: string }> {
    if (
      !(actions as readonly string[]).includes(grant.action) ||
      !['allow', 'deny'].includes(grant.effect) ||
      !['user', 'service'].includes(grant.principalKind) ||
      (grant.scope.workId && !grant.scope.projectId) ||
      (grant.expiresAt !== null &&
        (!Number.isFinite(grant.expiresAt.getTime()) || grant.expiresAt <= this.now()))
    )
      throw new IdentityError(422, 'GRANT_INVALID');
    return await this.uow.run(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (client) => {
        await this.identity.requireAdministrator(actor, client);
        const id = randomUUID();
        await client.query(
          'INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,work_id,module,expires_at,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
          [
            id,
            actor.organizationId,
            grant.principalKind,
            grant.principalId,
            grant.action,
            grant.effect,
            grant.scope.projectId ?? null,
            grant.scope.workId ?? null,
            grant.scope.module ?? null,
            grant.expiresAt,
            actor.userId,
          ],
        );
        return { id };
      },
    );
  }
  async revoke(actor: Actor, id: string): Promise<void> {
    await this.uow.run(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (client) => {
        await this.identity.requireAdministrator(actor, client);
        const result = await client.query(
          'DELETE FROM access_grants WHERE id=$1 AND organization_id=$2 RETURNING id',
          [id, actor.organizationId],
        );
        if (!result.rowCount) throw new IdentityError(404, 'GRANT_NOT_FOUND');
      },
    );
  }
  async list(actor: Actor) {
    return await this.uow.run(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (client) => {
        await this.identity.requireAdministrator(actor, client);
        return (
          await client.query(
            'SELECT id,principal_kind,principal_id,action,effect,project_id,work_id,module,expires_at FROM access_grants WHERE organization_id=$1 ORDER BY created_at DESC,id LIMIT 500',
            [actor.organizationId],
          )
        ).rows;
      },
    );
  }
}
