import { AccessService } from '../access/service.js';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { UnitOfWork, type Pool, type PoolClient } from '@vega/persistence';
import { IdentityError, type Actor, type IdentityService } from './service.js';

const actions = new Set(['projects.read', 'works.read', 'works.write']);
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export interface ServiceScope {
  action: string;
  projectId: string;
}
export interface ServicePrincipal {
  kind: 'service';
  id: string;
  organizationId: string;
  keyId: string;
  scopes: ServiceScope[];
}
export class ServiceAccounts {
  constructor(
    private readonly pool: Pool,
    private readonly identity: IdentityService,
    private readonly now: () => Date = () => new Date(),
  ) {}
  private async admin(client: PoolClient, actor: Actor): Promise<void> {
    await this.identity.requireRecentMfa(actor, client);
    const allowed = await client.query(
      "SELECT 1 FROM users u JOIN memberships m ON m.user_id=u.id AND m.organization_id=u.organization_id WHERE u.id=$1 AND u.organization_id=$2 AND u.state='active' AND u.security_version=$3 AND m.role='admin' AND m.state='active'",
      [actor.userId, actor.organizationId, actor.securityVersion],
    );
    if (!allowed.rowCount) throw new IdentityError(403, 'ADMIN_REQUIRED');
  }
  private async audit(
    client: PoolClient,
    organizationId: string,
    kind: 'user' | 'service',
    actor: string,
    action: string,
    target: string,
    outcome: 'allow' | 'deny' = 'allow',
  ) {
    await client.query(
      'INSERT INTO service_audit(id,organization_id,principal_kind,principal_id,action,target_id,outcome) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [randomUUID(), organizationId, kind, actor, action, target, outcome],
    );
  }
  private async key(
    client: PoolClient,
    organizationId: string,
    accountId: string,
    scopes: ServiceScope[],
    expiresAt: Date,
  ) {
    if (
      !Number.isFinite(expiresAt.getTime()) ||
      expiresAt <= this.now() ||
      expiresAt.getTime() > this.now().getTime() + 90 * 86400000
    )
      throw new IdentityError(422, 'KEY_EXPIRY_INVALID');
    const token = 'vega_sk_' + randomBytes(32).toString('hex'),
      id = randomUUID();
    await client.query(
      'INSERT INTO service_keys(id,organization_id,account_id,token_digest,scopes,created_at,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [id, organizationId, accountId, digest(token), JSON.stringify(scopes), this.now(), expiresAt],
    );
    return { id, token, expiresAt };
  }
  async create(actor: Actor, name: string, scopes: ServiceScope[], expiresAt: Date) {
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 100 ||
      !Array.isArray(scopes) ||
      scopes.length < 1 ||
      scopes.length > 100 ||
      scopes.some(
        (scope) =>
          !actions.has(scope.action) ||
          !uuid.test(scope.projectId) ||
          Object.keys(scope).some((key) => !['action', 'projectId'].includes(key)),
      )
    )
      throw new IdentityError(422, 'SERVICE_SCOPE_INVALID');
    return await new UnitOfWork(this.pool).run(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (client) => {
        await this.admin(client, actor);
        const accountId = randomUUID();
        await client.query(
          'INSERT INTO service_accounts(id,organization_id,name,created_by) VALUES($1,$2,$3,$4)',
          [accountId, actor.organizationId, name.trim(), actor.userId],
        );
        const key = await this.key(client, actor.organizationId, accountId, scopes, expiresAt);
        await this.audit(
          client,
          actor.organizationId,
          'user',
          actor.userId,
          'service.create',
          accountId,
        );
        return { accountId, ...key };
      },
    );
  }
  async list(actor: Actor) {
    return await new UnitOfWork(this.pool).run(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (client) => {
        await this.admin(client, actor);
        return (
          await client.query(
            'SELECT a.id,a.name,a.revoked_at,k.id AS key_id,k.scopes,k.expires_at,k.revoked_at AS key_revoked_at FROM service_accounts a JOIN service_keys k ON k.account_id=a.id WHERE a.organization_id=$1 ORDER BY a.created_at DESC,k.created_at DESC LIMIT 200',
            [actor.organizationId],
          )
        ).rows;
      },
    );
  }
  async rotate(actor: Actor, keyId: string, expiresAt: Date) {
    return await new UnitOfWork(this.pool).run(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (client) => {
        await this.admin(client, actor);
        const old = (
          await client.query<{ account_id: string; scopes: ServiceScope[] }>(
            'SELECT k.account_id,k.scopes FROM service_keys k JOIN service_accounts a ON a.id=k.account_id WHERE k.id=$1 AND k.organization_id=$2 AND k.revoked_at IS NULL AND a.revoked_at IS NULL FOR UPDATE OF a,k',
            [keyId, actor.organizationId],
          )
        ).rows[0];
        if (!old) throw new IdentityError(404, 'SERVICE_KEY_NOT_FOUND');
        const key = await this.key(
          client,
          actor.organizationId,
          old.account_id,
          old.scopes,
          expiresAt,
        );
        await client.query('UPDATE service_keys SET revoked_at=$2 WHERE id=$1', [
          keyId,
          this.now(),
        ]);
        await this.audit(
          client,
          actor.organizationId,
          'user',
          actor.userId,
          'service.rotate',
          keyId,
        );
        return key;
      },
    );
  }
  async revoke(actor: Actor, accountId: string): Promise<void> {
    await new UnitOfWork(this.pool).run(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (client) => {
        await this.admin(client, actor);
        const changed = await client.query(
          'UPDATE service_accounts SET revoked_at=$3 WHERE id=$1 AND organization_id=$2 RETURNING id',
          [accountId, actor.organizationId, this.now()],
        );
        if (!changed.rowCount) throw new IdentityError(404, 'SERVICE_ACCOUNT_NOT_FOUND');
        await client.query('UPDATE service_keys SET revoked_at=$2 WHERE account_id=$1', [
          accountId,
          this.now(),
        ]);
        await this.audit(
          client,
          actor.organizationId,
          'user',
          actor.userId,
          'service.revoke',
          accountId,
        );
      },
    );
  }
  /** A service key never produces a browser Actor or inherits its creator's user grants. */
  async authorize(token: string, action: string, projectId: string): Promise<ServicePrincipal> {
    if (!/^vega_sk_[a-f0-9]{64}$/.test(token)) throw new IdentityError(401, 'SERVICE_KEY_INVALID');
    const row = (
      await this.pool.query<{
        id: string;
        organization_id: string;
        account_id: string;
        scopes: ServiceScope[];
      }>('SELECT * FROM identity_private.service_key_for($1,$2)', [digest(token), this.now()])
    ).rows[0];
    if (!row) throw new IdentityError(401, 'SERVICE_KEY_INVALID');
    const keyAllowed =
      actions.has(action) &&
      row.scopes.some((scope) => scope.action === action && scope.projectId === projectId);
    const allowed =
      keyAllowed &&
      (await new AccessService(this.pool, this.identity, this.now).check(
        {
          kind: 'service',
          id: row.account_id,
          organizationId: row.organization_id,
          keyScopes: row.scopes,
        },
        action,
        { organizationId: row.organization_id, projectId },
      ));
    await new UnitOfWork(this.pool).run(
      { organizationId: row.organization_id, actorId: row.account_id },
      async (client) =>
        this.audit(
          client,
          row.organization_id,
          'service',
          row.account_id,
          actions.has(action) ? action : 'unknown',
          row.id,
          allowed ? 'allow' : 'deny',
        ),
    );
    if (!allowed) throw new IdentityError(403, 'SERVICE_SCOPE_DENIED');
    return {
      kind: 'service',
      id: row.account_id,
      organizationId: row.organization_id,
      keyId: row.id,
      scopes: row.scopes,
    };
  }
}
