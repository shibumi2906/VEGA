import { currentOperation } from '@vega/observability';
import { MfaCipher, newTotpSecret, totpCounter } from './mfa-crypto.js';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { normalizedEmail, type PasswordHasher } from '@vega/domain';
import { withTransaction, type Pool, type PoolClient } from '@vega/persistence';
import type { MailPort } from './mail.js';

export class IdentityError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}
export interface IdentityConfig {
  mfaEncryptionKey?: string;
  publicOrigin: string;
  csrfSecret: string;
  inviteTtlMs: number;
  resetTtlMs: number;
  emailTtlMs: number;
  idleTtlMs: number;
  absoluteTtlMs: number;
  rateWindowMs: number;
  loginLimit: number;
  ipLimit: number;
  recoveryLimit: number;
}
export const identityDefaults = {
  inviteTtlMs: 72 * 3600000,
  resetTtlMs: 30 * 60000,
  emailTtlMs: 30 * 60000,
  idleTtlMs: 30 * 60000,
  absoluteTtlMs: 12 * 3600000,
  rateWindowMs: 15 * 60000,
  loginLimit: 10,
  ipLimit: 30,
  recoveryLimit: 5,
};
export interface Actor {
  userId: string;
  organizationId: string;
  sessionId: string;
  securityVersion: number;
  role: 'admin' | 'member';
}
type UserRow = {
  id: string;
  organization_id: string;
  email: string;
  state: string;
  security_version: number;
  role?: 'admin' | 'member';
};
type TokenRow = {
  id: string;
  user_id: string;
  organization_id: string;
  purpose: string;
  new_email: string | null;
  expires_at: Date;
  consumed_at: Date | null;
  revoked_at: Date | null;
};
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const badLink = () => new IdentityError(410, 'INVALID_OR_EXPIRED_LINK');

export class IdentityService {
  private dummyHash: Promise<string>;
  constructor(
    readonly pool: Pool,
    readonly hasher: PasswordHasher,
    readonly mail: MailPort,
    readonly config: IdentityConfig,
    readonly now: () => Date = () => new Date(),
  ) {
    const url = new URL(config.publicOrigin);
    if (url.origin !== config.publicOrigin || url.protocol !== 'https:')
      throw new Error('Identity publicOrigin must be an HTTPS origin');
    if (config.csrfSecret.length < 64)
      throw new Error('CSRF secret must contain at least 64 characters');
    for (const [key, value] of Object.entries(config))
      if (typeof value === 'number' && (!Number.isSafeInteger(value) || value <= 0))
        throw new Error('Invalid identity configuration ' + key);
    if (config.idleTtlMs > config.absoluteTtlMs) throw new Error('Idle TTL exceeds absolute TTL');
    this.dummyHash = hasher.hash('VEGA synthetic dummy password only');
  }
  private async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    return await withTransaction(this.pool, work);
  }
  private async admin(client: PoolClient, actor: Actor): Promise<void> {
    await this.requireRecentMfa(actor, client);
    const found = await client.query(
      "SELECT u.id FROM users u JOIN memberships m ON m.user_id=u.id AND m.organization_id=u.organization_id WHERE u.id=$1 AND u.organization_id=$2 AND u.state='active' AND m.state='active' AND m.role='admin' AND u.security_version=$3 FOR SHARE OF u,m",
      [actor.userId, actor.organizationId, actor.securityVersion],
    );
    if (!found.rowCount) throw new IdentityError(403, 'ADMIN_REQUIRED');
  }
  private async createToken(
    client: PoolClient,
    user: UserRow,
    purpose: string,
    ttl: number,
    newEmail?: string,
  ) {
    const token = randomBytes(32).toString('hex'),
      id = randomUUID(),
      now = this.now();
    await client.query(
      'UPDATE identity_tokens SET revoked_at=$3 WHERE user_id=$1 AND purpose=$2 AND consumed_at IS NULL AND revoked_at IS NULL',
      [user.id, purpose, now],
    );
    await client.query(
      'INSERT INTO identity_tokens(id,organization_id,user_id,purpose,token_digest,new_email,created_at,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [
        id,
        user.organization_id,
        user.id,
        purpose,
        digest(token),
        newEmail ?? null,
        now,
        new Date(now.getTime() + ttl),
      ],
    );
    return { id, token };
  }
  private async deliver(id: string, to: string, purpose: string, token: string): Promise<void> {
    // Fragment keeps the secret out of HTTP access logs and Referer. Browser posts it explicitly.
    try {
      await this.mail.send({
        to,
        subject: 'VEGA ' + purpose,
        text: `VEGA ${purpose}\n${this.config.publicOrigin}/account/${purpose}#token=${token}\nСсылка одноразовая. Если вы её не запрашивали, проигнорируйте письмо.`,
      });
    } catch {
      throw new IdentityError(503, 'MAIL_DELIVERY_FAILED');
    }
    await this.pool.query('UPDATE identity_tokens SET delivered_at=$2 WHERE id=$1', [
      id,
      this.now(),
    ]);
  }
  private async queueNotice(client: PoolClient, user: UserRow, template: string): Promise<string> {
    const id = randomUUID();
    await client.query(
      'INSERT INTO identity_notifications(id,organization_id,user_id,recipient,template,created_at) VALUES($1,$2,$3,$4,$5,$6)',
      [id, user.organization_id, user.id, user.email, template, this.now()],
    );
    return id;
  }
  private async deliverNotice(id: string): Promise<void> {
    const notice = (
      await this.pool.query<{ recipient: string; template: string }>(
        'SELECT recipient,template FROM identity_notifications WHERE id=$1 AND delivery_state<>$2',
        [id, 'sent'],
      )
    ).rows[0];
    if (!notice) return;
    const templates: Record<string, { subject: string; text: string }> = {
      mfa_recovered: {
        subject: 'VEGA восстановление MFA',
        text: 'Второй фактор восстановлен оператором. Все сессии отозваны. Войдите с паролем и настройте новый второй фактор. Если вы этого не запрашивали, свяжитесь с администратором.',
      },
      password_changed: {
        subject: 'VEGA пароль изменён',
        text: 'Пароль VEGA изменён. Остальные сессии отозваны.',
      },
      password_reset: {
        subject: 'VEGA пароль восстановлен',
        text: 'Пароль VEGA восстановлен. Все прежние сессии отозваны.',
      },
      email_change_requested: {
        subject: 'VEGA запрошена смена почты',
        text: 'Запрошена смена почты VEGA. До подтверждения новой почты адрес не изменяется.',
      },
      email_changed: {
        subject: 'VEGA почта изменена',
        text: 'Новая почта VEGA подтверждена. Остальные сессии отозваны.',
      },
    };
    try {
      await this.mail.send({ to: notice.recipient, ...templates[notice.template]! });
      await this.pool.query(
        "UPDATE identity_notifications SET delivery_state='sent',sent_at=$2 WHERE id=$1",
        [id, this.now()],
      );
    } catch {
      await this.pool.query(
        "UPDATE identity_notifications SET delivery_state='failed' WHERE id=$1",
        [id],
      );
    }
  }
  /** Operator/background-worker port; not exposed as a public HTTP endpoint. */
  async retryNotifications(): Promise<void> {
    for (const row of (
      await this.pool.query<{ id: string }>(
        "SELECT id FROM identity_notifications WHERE delivery_state<>'sent' ORDER BY created_at,id LIMIT 100",
      )
    ).rows)
      await this.deliverNotice(row.id);
  }
  async limitPublicLink(action: string, ip: string): Promise<void> {
    await this.rate('public-link-' + action, ip, this.config.ipLimit);
  }
  async bootstrap(emailInput: string): Promise<{ invitationId: string }> {
    const email = normalizedEmail(emailInput);
    const result = await this.transaction(async (client) => {
      if ((await client.query('SELECT current_user AS role')).rows[0].role !== 'vega_migrator')
        throw new IdentityError(403, 'OPERATOR_REQUIRED');
      await client.query('SELECT pg_advisory_xact_lock(73018)');
      if ((await client.query("SELECT 1 FROM memberships WHERE role='admin' LIMIT 1")).rowCount)
        throw new IdentityError(409, 'BOOTSTRAP_ALREADY_COMPLETED');
      let organization = (await client.query('SELECT id FROM organizations WHERE is_primary'))
        .rows[0] as { id: string } | undefined;
      if (!organization) {
        organization = { id: randomUUID() };
        await client.query('INSERT INTO organizations(id,name,is_primary) VALUES($1,$2,true)', [
          organization.id,
          'VEGA',
        ]);
      }
      const user: UserRow = {
        id: randomUUID(),
        organization_id: organization.id,
        email,
        state: 'invited',
        security_version: 1,
      };
      await client.query(
        "INSERT INTO users(id,organization_id,email,state) VALUES($1,$2,$3,'invited')",
        [user.id, user.organization_id, email],
      );
      await client.query(
        "INSERT INTO memberships(id,organization_id,user_id,role,state) VALUES($1,$2,$3,'admin','invited')",
        [randomUUID(), user.organization_id, user.id],
      );
      await client.query(
        'INSERT INTO identity_private.operator_audit(id,organization_id,action) VALUES($1,$2,$3)',
        [randomUUID(), user.organization_id, 'bootstrap_admin_invitation'],
      );
      return {
        ...(await this.createToken(client, user, 'bootstrap', this.config.inviteTtlMs)),
        email,
      };
    });
    await this.deliver(result.id, result.email, 'bootstrap', result.token);
    return { invitationId: result.id };
  }
  async invite(actor: Actor, emailInput: string): Promise<{ invitationId: string }> {
    const email = normalizedEmail(emailInput);
    const result = await this.transaction(async (client) => {
      await this.admin(client, actor);
      await client.query('SELECT pg_advisory_xact_lock(73019,hashtext($1))', [email]);
      let user = (
        await client.query<UserRow>('SELECT * FROM users WHERE email_normalized=$1 FOR UPDATE', [
          email,
        ])
      ).rows[0];
      if (user && (user.organization_id !== actor.organizationId || user.state !== 'invited'))
        throw new IdentityError(409, 'INVITATION_UNAVAILABLE');
      if (!user) {
        user = {
          id: randomUUID(),
          organization_id: actor.organizationId,
          email,
          state: 'invited',
          security_version: 1,
        };
        await client.query(
          "INSERT INTO users(id,organization_id,email,state) VALUES($1,$2,$3,'invited')",
          [user.id, user.organization_id, email],
        );
        await client.query(
          "INSERT INTO memberships(id,organization_id,user_id,role,state) VALUES($1,$2,$3,'member','invited')",
          [randomUUID(), user.organization_id, user.id],
        );
      }
      return await this.createToken(client, user, 'invite', this.config.inviteTtlMs);
    });
    await this.deliver(result.id, email, 'invite', result.token);
    return { invitationId: result.id };
  }
  async invitations(actor: Actor) {
    return await this.transaction(async (client) => {
      await this.admin(client, actor);
      return (
        await client.query(
          'SELECT t.id,u.email,t.created_at,t.expires_at,t.consumed_at,t.revoked_at,t.delivered_at FROM identity_tokens t JOIN users u ON u.id=t.user_id WHERE t.organization_id=$1 AND t.purpose IN ($2,$3) ORDER BY t.created_at DESC LIMIT 200',
          [actor.organizationId, 'invite', 'bootstrap'],
        )
      ).rows;
    });
  }
  async revokeInvitation(actor: Actor, id: string): Promise<void> {
    await this.transaction(async (client) => {
      await this.admin(client, actor);
      const result = await client.query(
        "UPDATE identity_tokens SET revoked_at=$3 WHERE id=$1 AND organization_id=$2 AND purpose IN ('invite','bootstrap') AND consumed_at IS NULL RETURNING id",
        [id, actor.organizationId, this.now()],
      );
      if (!result.rowCount) throw new IdentityError(404, 'INVITATION_NOT_FOUND');
    });
  }
  private async consume<T>(
    token: string,
    purposes: string[],
    work: (client: PoolClient, user: UserRow, link: TokenRow) => Promise<T>,
  ): Promise<T> {
    if (!/^[a-f0-9]{64}$/.test(token)) throw badLink();
    return await this.transaction(async (client) => {
      const first = (
        await client.query<TokenRow>('SELECT * FROM identity_tokens WHERE token_digest=$1', [
          digest(token),
        ])
      ).rows[0];
      if (!first) throw badLink();
      const user = (
        await client.query<UserRow>('SELECT * FROM users WHERE id=$1 FOR UPDATE', [first.user_id])
      ).rows[0];
      const link = (
        await client.query<TokenRow>(
          'SELECT * FROM identity_tokens WHERE token_digest=$1 FOR UPDATE',
          [digest(token)],
        )
      ).rows[0];
      if (
        !user ||
        !link ||
        !purposes.includes(link.purpose) ||
        link.consumed_at ||
        link.revoked_at ||
        link.expires_at.getTime() <= this.now().getTime() ||
        user.state === 'blocked'
      )
        throw badLink();
      const result = await work(client, user, link);
      await client.query('UPDATE identity_tokens SET consumed_at=$2 WHERE id=$1', [
        link.id,
        this.now(),
      ]);
      return result;
    });
  }
  async acceptInvitation(token: string, password: string): Promise<void> {
    await this.consume(token, ['invite', 'bootstrap'], async (client, user) => {
      if (user.state !== 'invited') throw badLink();
      const hash = await this.hasher.hash(password);
      await client.query('SELECT identity_private.set_credential($1,$2)', [user.id, hash]);
      await client.query("UPDATE users SET state='active',email_verified_at=$2 WHERE id=$1", [
        user.id,
        this.now(),
      ]);
      await client.query("UPDATE memberships SET state='active' WHERE user_id=$1", [user.id]);
    });
  }
  private async rate(scope: string, value: string, limit: number): Promise<void> {
    const now = this.now();
    const result = await this.pool.query<{ attempts: number }>(
      `INSERT INTO identity_rate_limits(bucket,window_start,attempts) VALUES($1,$2,1) ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN identity_rate_limits.window_start<=$3 THEN 1 ELSE identity_rate_limits.attempts+1 END,window_start=CASE WHEN identity_rate_limits.window_start<=$3 THEN $2 ELSE identity_rate_limits.window_start END RETURNING attempts`,
      [scope + ':' + digest(value), now, new Date(now.getTime() - this.config.rateWindowMs)],
    );
    if (result.rows[0]!.attempts > limit) throw new IdentityError(429, 'RATE_LIMITED');
  }
  csrf(token: string): string {
    return createHmac('sha256', this.config.csrfSecret).update(token).digest('hex');
  }
  checkCsrf(token: string, submitted: string | undefined): void {
    const expected = Buffer.from(this.csrf(token));
    const actual = Buffer.from(submitted ?? '');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
      throw new IdentityError(403, 'CSRF_REJECTED');
  }
  async login(emailInput: string, password: string, ip: string, device: string) {
    const email = normalizedEmail(emailInput);
    await this.rate('login-ip', ip, this.config.ipLimit);
    await this.rate('login-account', email, this.config.loginLimit);
    const candidate = (
      await this.pool.query<UserRow>('SELECT * FROM users WHERE email_normalized=$1', [email])
    ).rows[0];
    const stored = candidate
      ? (
          await this.pool.query<{ hash: string | null }>(
            'SELECT identity_private.credential_for($1) AS hash',
            [candidate.id],
          )
        ).rows[0]!.hash
      : null;
    const valid = await this.hasher.verify(stored ?? (await this.dummyHash), password);
    if (!valid || !candidate || candidate.state !== 'active') {
      await this.pool.query('SELECT identity_private.record_login_failure($1,$2)', [
        email,
        currentOperation()?.correlationId ?? randomUUID(),
      ]);
      throw new IdentityError(401, 'INVALID_CREDENTIALS');
    }
    return await this.transaction(async (client) => {
      const user = (
        await client.query<UserRow>(
          "SELECT u.*,m.role FROM users u JOIN memberships m ON m.user_id=u.id AND m.organization_id=u.organization_id WHERE u.id=$1 AND m.state='active' FOR UPDATE OF u",
          [candidate.id],
        )
      ).rows[0];
      if (!user || user.state !== 'active' || user.security_version !== candidate.security_version)
        throw new IdentityError(401, 'INVALID_CREDENTIALS');
      const token = randomBytes(32).toString('hex'),
        id = randomUUID(),
        now = this.now();
      await client.query(
        'INSERT INTO auth_sessions(id,organization_id,user_id,token_digest,security_version,device_label,created_at,last_seen_at,absolute_expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$7,$8)',
        [
          id,
          user.organization_id,
          user.id,
          digest(token),
          user.security_version,
          device.slice(0, 100) || 'Browser',
          now,
          new Date(now.getTime() + this.config.absoluteTtlMs),
        ],
      );
      return { token, csrfToken: this.csrf(token), userId: user.id };
    });
  }
  async authenticate(token: string, allowPendingMfa = false): Promise<Actor> {
    if (!/^[a-f0-9]{64}$/.test(token)) throw new IdentityError(401, 'SESSION_REQUIRED');
    const now = this.now();
    const result = await this.pool.query<{
      user_id: string;
      organization_id: string;
      id: string;
      security_version: number;
      role: 'admin' | 'member';
    }>(
      `UPDATE auth_sessions s SET last_seen_at=$2 FROM users u,memberships m WHERE s.token_digest=$1 AND s.user_id=u.id AND m.user_id=u.id AND m.organization_id=s.organization_id AND u.state='active' AND m.state='active' AND s.revoked_at IS NULL AND s.security_version=u.security_version AND s.absolute_expires_at>$2 AND s.last_seen_at>$3 RETURNING s.user_id,s.organization_id,s.id,s.security_version,m.role`,
      [digest(token), now, new Date(now.getTime() - this.config.idleTtlMs)],
    );
    const row = result.rows[0];
    if (!row) throw new IdentityError(401, 'SESSION_REQUIRED');
    const factor = (
      await this.pool.query<{ confirmed_at: Date | null }>(
        'SELECT confirmed_at FROM identity_private.mfa_factor($1)',
        [row.user_id],
      )
    ).rows[0];
    if (
      (factor?.confirmed_at ||
        (await this.pool.query('SELECT 1 FROM users WHERE id=$1 AND mfa_required', [row.user_id]))
          .rowCount) &&
      !allowPendingMfa
    ) {
      const verified = await this.pool.query(
        'SELECT 1 FROM auth_sessions WHERE id=$1 AND mfa_verified_at IS NOT NULL',
        [row.id],
      );
      if (!verified.rowCount) throw new IdentityError(403, 'MFA_REQUIRED');
    }
    return {
      userId: row.user_id,
      organizationId: row.organization_id,
      sessionId: row.id,
      securityVersion: row.security_version,
      role: row.role,
    };
  }
  async sessions(actor: Actor) {
    return (
      await this.pool.query(
        'SELECT id,device_label,created_at,last_seen_at,absolute_expires_at FROM auth_sessions WHERE user_id=$1 AND revoked_at IS NULL AND absolute_expires_at>$2 AND last_seen_at>$3 ORDER BY created_at,id LIMIT 100',
        [actor.userId, this.now(), new Date(this.now().getTime() - this.config.idleTtlMs)],
      )
    ).rows;
  }
  async logout(actor: Actor, all = false): Promise<void> {
    await this.pool.query(
      'UPDATE auth_sessions SET revoked_at=$3 WHERE user_id=$1 AND ($4 OR id=$2)',
      [actor.userId, actor.sessionId, this.now(), all],
    );
  }
  async revokeSession(actor: Actor, id: string): Promise<void> {
    const result = await this.pool.query(
      'UPDATE auth_sessions SET revoked_at=$3 WHERE id=$1 AND user_id=$2 RETURNING id',
      [id, actor.userId, this.now()],
    );
    if (!result.rowCount) throw new IdentityError(404, 'SESSION_NOT_FOUND');
  }
  async blockUser(actor: Actor, userId: string): Promise<void> {
    await this.transaction(async (client) => {
      await this.admin(client, actor);
      if (userId === actor.userId) throw new IdentityError(409, 'SELF_BLOCK_NOT_ALLOWED');
      const result = await client.query(
        "UPDATE users SET state='blocked',security_version=security_version+1 WHERE id=$1 AND organization_id=$2 RETURNING id",
        [userId, actor.organizationId],
      );
      if (!result.rowCount) throw new IdentityError(404, 'USER_NOT_FOUND');
      await client.query("UPDATE memberships SET state='blocked' WHERE user_id=$1", [userId]);
      await client.query('UPDATE auth_sessions SET revoked_at=$2 WHERE user_id=$1', [
        userId,
        this.now(),
      ]);
      await client.query(
        'UPDATE identity_tokens SET revoked_at=$2 WHERE user_id=$1 AND consumed_at IS NULL',
        [userId, this.now()],
      );
    });
  }
  async requestReset(emailInput: string, ip: string): Promise<void> {
    const email = normalizedEmail(emailInput);
    await this.rate('reset-ip', ip, this.config.ipLimit);
    await this.rate('reset-account', email, this.config.recoveryLimit);
    const result = await this.transaction(async (client) => {
      const user = (
        await client.query<UserRow>(
          "SELECT * FROM users WHERE email_normalized=$1 AND state='active' FOR UPDATE",
          [email],
        )
      ).rows[0];
      return user ? await this.createToken(client, user, 'reset', this.config.resetTtlMs) : null;
    });
    if (result)
      try {
        await this.deliver(result.id, email, 'reset', result.token);
      } catch {
        /* Neutral response; never reveal existence or mail transport state. */
      }
  }
  async resetPassword(token: string, password: string): Promise<void> {
    const noticeId = await this.consume(token, ['reset'], async (client, user) => {
      if (user.state !== 'active') throw badLink();
      const hash = await this.hasher.hash(password);
      await client.query('SELECT identity_private.set_credential($1,$2)', [user.id, hash]);
      await client.query('UPDATE users SET security_version=security_version+1 WHERE id=$1', [
        user.id,
      ]);
      await client.query('UPDATE auth_sessions SET revoked_at=$2 WHERE user_id=$1', [
        user.id,
        this.now(),
      ]);
      return await this.queueNotice(client, user, 'password_reset');
    });
    await this.deliverNotice(noticeId);
  }
  private async currentUser(client: PoolClient, actor: Actor): Promise<UserRow> {
    const user = (
      await client.query<UserRow>('SELECT * FROM users WHERE id=$1 FOR UPDATE', [actor.userId])
    ).rows[0];
    const session = await client.query(
      'SELECT id FROM auth_sessions WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND security_version=$3',
      [actor.sessionId, actor.userId, actor.securityVersion],
    );
    if (
      !user ||
      user.state !== 'active' ||
      user.security_version !== actor.securityVersion ||
      !session.rowCount
    )
      throw new IdentityError(401, 'SESSION_REQUIRED');
    return user;
  }
  async changePassword(actor: Actor, currentPassword: string, password: string): Promise<void> {
    await this.rate('password-change', actor.userId, this.config.recoveryLimit);
    const oldHash = (
      await this.pool.query<{ hash: string }>(
        'SELECT identity_private.credential_for($1) AS hash',
        [actor.userId],
      )
    ).rows[0]!.hash;
    if (!(await this.hasher.verify(oldHash, currentPassword)))
      throw new IdentityError(401, 'INVALID_CREDENTIALS');
    const hash = await this.hasher.hash(password);
    const noticeId = await this.transaction(async (client) => {
      const user = await this.currentUser(client, actor);
      const live = (
        await client.query<{ hash: string }>('SELECT identity_private.credential_for($1) AS hash', [
          actor.userId,
        ])
      ).rows[0]!.hash;
      if (live !== oldHash) throw new IdentityError(409, 'CREDENTIAL_CHANGED');
      await client.query('SELECT identity_private.set_credential($1,$2)', [actor.userId, hash]);
      await client.query('UPDATE users SET security_version=security_version+1 WHERE id=$1', [
        actor.userId,
      ]);
      await client.query('UPDATE auth_sessions SET revoked_at=$3 WHERE user_id=$1 AND id<>$2', [
        actor.userId,
        actor.sessionId,
        this.now(),
      ]);
      await client.query(
        'UPDATE auth_sessions SET security_version=security_version+1 WHERE id=$1',
        [actor.sessionId],
      );
      return await this.queueNotice(client, user, 'password_changed');
    });
    await this.deliverNotice(noticeId);
  }
  async requestEmailChange(
    actor: Actor,
    emailInput: string,
    currentPassword: string,
  ): Promise<void> {
    const email = normalizedEmail(emailInput);
    await this.rate('email-change', actor.userId, this.config.recoveryLimit);
    const hash = (
      await this.pool.query<{ hash: string }>(
        'SELECT identity_private.credential_for($1) AS hash',
        [actor.userId],
      )
    ).rows[0]!.hash;
    if (!(await this.hasher.verify(hash, currentPassword)))
      throw new IdentityError(401, 'INVALID_CREDENTIALS');
    const result = await this.transaction(async (client) => {
      const user = await this.currentUser(client, actor);
      if ((await client.query('SELECT id FROM users WHERE email_normalized=$1', [email])).rowCount)
        throw new IdentityError(409, 'EMAIL_UNAVAILABLE');
      return {
        ...(await this.createToken(client, user, 'email_change', this.config.emailTtlMs, email)),
        noticeId: await this.queueNotice(client, user, 'email_change_requested'),
      };
    });
    try {
      await this.deliver(result.id, email, 'email_change', result.token);
    } finally {
      await this.deliverNotice(result.noticeId);
    }
  }
  async confirmEmailChange(actor: Actor, token: string): Promise<void> {
    const noticeId = await this.consume(token, ['email_change'], async (client, user, link) => {
      if (
        user.id !== actor.userId ||
        user.organization_id !== actor.organizationId ||
        !link.new_email
      )
        throw badLink();
      await this.currentUser(client, actor);
      try {
        await client.query(
          'UPDATE users SET email=$2,email_verified_at=$3,security_version=security_version+1 WHERE id=$1',
          [user.id, link.new_email, this.now()],
        );
      } catch (error) {
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === '23505'
        )
          throw new IdentityError(409, 'EMAIL_UNAVAILABLE');
        throw error;
      }
      await client.query('UPDATE auth_sessions SET revoked_at=$3 WHERE user_id=$1 AND id<>$2', [
        user.id,
        actor.sessionId,
        this.now(),
      ]);
      await client.query(
        'UPDATE auth_sessions SET security_version=security_version+1 WHERE id=$1',
        [actor.sessionId],
      );
      return await this.queueNotice(client, user, 'email_changed');
    });
    await this.deliverNotice(noticeId);
  }
  private cipher(): MfaCipher {
    if (!this.config.mfaEncryptionKey) throw new IdentityError(503, 'MFA_KEY_UNAVAILABLE');
    return new MfaCipher(this.config.mfaEncryptionKey);
  }
  async requireRecentMfa(actor: Actor, client: Pool | PoolClient = this.pool): Promise<void> {
    const result = await client.query(
      'SELECT 1 FROM auth_sessions WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND security_version=$3 AND mfa_verified_at>$4 AND absolute_expires_at>$5 AND last_seen_at>$6',
      [
        actor.sessionId,
        actor.userId,
        actor.securityVersion,
        new Date(this.now().getTime() - 5 * 60000),
        this.now(),
        new Date(this.now().getTime() - this.config.idleTtlMs),
      ],
    );
    if (!result.rowCount) throw new IdentityError(403, 'MFA_STEP_UP_REQUIRED');
  }
  async mfaStatus(actor: Actor) {
    const factor = (
      await this.pool.query<{ confirmed_at: Date | null }>(
        'SELECT confirmed_at FROM identity_private.mfa_factor($1)',
        [actor.userId],
      )
    ).rows[0];
    const session = (
      await this.pool.query<{ mfa_verified_at: Date | null }>(
        'SELECT mfa_verified_at FROM auth_sessions WHERE id=$1 AND user_id=$2',
        [actor.sessionId, actor.userId],
      )
    ).rows[0];
    return {
      required:
        actor.role === 'admin' ||
        !!(
          await this.pool.query('SELECT 1 FROM users WHERE id=$1 AND mfa_required', [actor.userId])
        ).rowCount,
      enabled: !!factor?.confirmed_at,
      verified: !!session?.mfa_verified_at,
      administrator: actor.role === 'admin',
    };
  }
  async enrollMfa(actor: Actor, password: string) {
    await this.rate('mfa-enroll', actor.userId, this.config.recoveryLimit);
    const hash = (
      await this.pool.query<{ hash: string }>(
        'SELECT identity_private.credential_for($1) AS hash',
        [actor.userId],
      )
    ).rows[0]!.hash;
    if (!(await this.hasher.verify(hash, password)))
      throw new IdentityError(401, 'INVALID_CREDENTIALS');
    const secret = newTotpSecret(),
      cipher = this.cipher();
    await this.transaction(async (client) => {
      const user = await this.currentUser(client, actor);
      const factor = (
        await client.query<{ confirmed_at: Date | null }>(
          'SELECT * FROM identity_private.mfa_factor($1)',
          [actor.userId],
        )
      ).rows[0];
      if (factor?.confirmed_at) throw new IdentityError(409, 'MFA_ALREADY_ENABLED');
      await client.query('SELECT identity_private.mfa_enroll($1,$2,$3)', [
        actor.userId,
        cipher.seal(secret, actor.userId),
        new Date(this.now().getTime() + 10 * 60000),
      ]);
      // Account labels contain no password and are only returned to the authenticated enrolment screen.
      void user;
    });
    return {
      secret,
      uri:
        'otpauth://totp/VEGA:' +
        encodeURIComponent(actor.userId) +
        '?secret=' +
        secret +
        '&issuer=VEGA&algorithm=SHA1&digits=6&period=30',
    };
  }
  async confirmMfa(actor: Actor, code: string) {
    await this.rate('mfa-confirm', actor.userId, this.config.recoveryLimit);
    return await this.transaction(async (client) => {
      await this.currentUser(client, actor);
      const factor = (
        await client.query<{
          encrypted_secret: string;
          confirmed_at: Date | null;
          enrollment_expires_at: Date;
          last_counter: string;
        }>('SELECT * FROM identity_private.mfa_factor($1)', [actor.userId])
      ).rows[0];
      if (!factor || factor.confirmed_at || factor.enrollment_expires_at <= this.now())
        throw new IdentityError(410, 'MFA_ENROLLMENT_EXPIRED');
      const counter = totpCounter(
        this.cipher().open(factor.encrypted_secret, actor.userId),
        code,
        this.now(),
        Number(factor.last_counter),
      );
      if (counter === null) throw new IdentityError(401, 'MFA_INVALID');
      const codes = Array.from({ length: 10 }, () => randomBytes(16).toString('hex'));
      await client.query('SELECT identity_private.mfa_confirm($1,$2,$3,$4)', [
        actor.userId,
        counter,
        this.now(),
        codes.map(digest),
      ]);
      await client.query('UPDATE auth_sessions SET revoked_at=$3 WHERE user_id=$1 AND id<>$2', [
        actor.userId,
        actor.sessionId,
        this.now(),
      ]);
      await client.query('UPDATE auth_sessions SET mfa_verified_at=$2 WHERE id=$1', [
        actor.sessionId,
        this.now(),
      ]);
      return { recoveryCodes: codes };
    });
  }
  async challengeMfa(actor: Actor, code: string): Promise<void> {
    await this.rate('mfa-challenge', actor.userId, this.config.recoveryLimit);
    await this.transaction(async (client) => {
      await this.currentUser(client, actor);
      const factor = (
        await client.query<{
          encrypted_secret: string;
          confirmed_at: Date | null;
          last_counter: string;
        }>('SELECT * FROM identity_private.mfa_factor($1)', [actor.userId])
      ).rows[0];
      if (!factor?.confirmed_at) throw new IdentityError(403, 'MFA_ENROLL_REQUIRED');
      const recovery = /^[a-f0-9]{32}$/.test(code);
      const counter = recovery
        ? null
        : totpCounter(
            this.cipher().open(factor.encrypted_secret, actor.userId),
            code,
            this.now(),
            Number(factor.last_counter),
          );
      if (!recovery && counter === null) throw new IdentityError(401, 'MFA_INVALID');
      const used = (
        await client.query<{ used: boolean }>(
          'SELECT identity_private.mfa_use($1,$2,$3,$4) AS used',
          [actor.userId, counter, recovery ? digest(code) : null, this.now()],
        )
      ).rows[0]!.used;
      if (!used) throw new IdentityError(401, 'MFA_INVALID');
      await client.query('UPDATE auth_sessions SET mfa_verified_at=$2 WHERE id=$1', [
        actor.sessionId,
        this.now(),
      ]);
    });
  }
  async recoverMfa(userId: string, caseReference: string): Promise<void> {
    if (!/^[A-Za-z0-9_-]{6,80}$/.test(caseReference))
      throw new IdentityError(422, 'RECOVERY_CASE_REQUIRED');
    const noticeId = await this.transaction(async (client) => {
      if ((await client.query('SELECT current_user AS role')).rows[0].role !== 'vega_migrator')
        throw new IdentityError(403, 'OPERATOR_REQUIRED');
      const user = (
        await client.query<UserRow>(
          "SELECT * FROM users WHERE id=$1 AND state='active' FOR UPDATE",
          [userId],
        )
      ).rows[0];
      if (!user) throw new IdentityError(404, 'USER_NOT_FOUND');
      await client.query('DELETE FROM identity_private.mfa_recovery_codes WHERE user_id=$1', [
        userId,
      ]);
      await client.query('DELETE FROM identity_private.mfa_factors WHERE user_id=$1', [userId]);
      await client.query(
        'UPDATE users SET mfa_required=true,security_version=security_version+1 WHERE id=$1',
        [userId],
      );
      await client.query('UPDATE auth_sessions SET revoked_at=$2 WHERE user_id=$1', [
        userId,
        this.now(),
      ]);
      await client.query(
        'UPDATE identity_tokens SET revoked_at=$2 WHERE user_id=$1 AND consumed_at IS NULL',
        [userId, this.now()],
      );
      await client.query(
        'INSERT INTO identity_private.operator_audit(id,organization_id,action) VALUES($1,$2,$3)',
        [randomUUID(), user.organization_id, 'mfa_recovery:' + userId + ':' + caseReference],
      );
      return await this.queueNotice(client, user, 'mfa_recovered');
    });
    await this.deliverNotice(noticeId);
  }
  async requireAdministrator(actor: Actor, client?: PoolClient): Promise<void> {
    const check = async (connection: PoolClient) => {
      await this.currentUser(connection, actor);
      await this.admin(connection, actor);
    };
    if (client) await check(client);
    else await this.transaction(check);
  }
  async members(actor: Actor) {
    return await this.transaction(async (client) => {
      await this.admin(client, actor);
      return (
        await client.query(
          "SELECT u.id,u.email,u.state FROM users u JOIN memberships m ON m.user_id=u.id AND m.organization_id=u.organization_id WHERE u.organization_id=$1 AND m.state='active' ORDER BY u.email_normalized LIMIT 500",
          [actor.organizationId],
        )
      ).rows;
    });
  }
}
