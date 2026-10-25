import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import {
  IdentityService,
  identityDefaults,
  type Actor,
} from '../../packages/application/dist/index.js';
import type { Pool } from '../../packages/persistence/src/index.js';

const actor: Actor = {
  userId: randomUUID(),
  organizationId: randomUUID(),
  sessionId: randomUUID(),
  securityVersion: 1,
  role: 'admin',
};
function fixture(localPasswordOnly = false, live = true) {
  const queries: string[] = [];
  const pool = {
    async query(sql: string) {
      queries.push(sql);
      if (sql.startsWith('UPDATE auth_sessions'))
        return {
          rows: live
            ? [
                {
                  user_id: actor.userId,
                  organization_id: actor.organizationId,
                  id: actor.sessionId,
                  security_version: 1,
                  role: 'admin',
                  mfa_allowed: false,
                },
              ]
            : [],
          rowCount: live ? 1 : 0,
        };
      return { rows: [], rowCount: live && localPasswordOnly ? 1 : 0 };
    },
  } as unknown as Pool;
  const config = {
    ...identityDefaults,
    publicOrigin: 'https://127.0.0.1:3443',
    csrfSecret: 'test-only-'.repeat(10),
    localPasswordOnly,
  };
  const hasher = {
    async hash() {
      return 'synthetic';
    },
    async verify() {
      return true;
    },
  };
  const mail = { async send() {} };
  return {
    service: new IdentityService(pool, hasher, mail, config),
    queries,
    pool,
    hasher,
    mail,
    config,
  };
}
test('local mode permits password session and admin step-up without MFA and hides MFA requirements', async () => {
  const { service, queries } = fixture(true);
  assert.deepEqual(await service.authenticate('a'.repeat(64)), actor);
  await service.requireRecentMfa(actor);
  assert.ok(queries.at(-1)!.includes('revoked_at IS NULL'));
  assert.ok(queries.at(-1)!.includes('absolute_expires_at>'));
  assert.ok(!queries.at(-1)!.includes('mfa_verified_at'));
  assert.deepEqual(await service.mfaStatus(actor), {
    required: false,
    enabled: false,
    verified: false,
    administrator: true,
  });
});
test('local mode still rejects missing expired or revoked sessions', async () => {
  const { service } = fixture(true, false);
  await assert.rejects(service.authenticate('a'.repeat(64)), /SESSION_REQUIRED/);
  await assert.rejects(service.requireRecentMfa(actor), /SESSION_REQUIRED/);
});
test('normal mode retains mandatory MFA and five-minute step-up', async () => {
  const { service, queries } = fixture();
  await assert.rejects(service.authenticate('a'.repeat(64)), /MFA_REQUIRED/);
  await assert.rejects(service.requireRecentMfa(actor), /MFA_STEP_UP_REQUIRED/);
  assert.ok(queries.at(-1)!.includes('mfa_verified_at>'));
});
test('password-only configuration is rejected outside loopback', () => {
  const { pool, hasher, mail, config } = fixture(true);
  assert.throws(
    () =>
      new IdentityService(pool, hasher, mail, { ...config, publicOrigin: 'https://example.com' }),
    /loopback/,
  );
});
