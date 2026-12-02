import { serverMail } from '../server/mail.js';
import { parseArgs } from 'node:util';
import { randomBytes } from 'node:crypto';
import { Pool, Argon2PasswordHasher } from '../../packages/persistence/src/index.js';
import { configuration } from '../database/config.js';
import { serverIdentityConfig } from '../server/config.js';
import {
  IdentityService,
  identityDefaults,
  LocalSmtpMail,
} from '../../packages/application/dist/index.js';

// Run only after the operator has verified identity through the company's separate recovery process.
// A case reference is mandatory; email/password reset alone is never sufficient authorization.
const { values } = parseArgs({ options: { user: { type: 'string' }, case: { type: 'string' } } });
if (
  !values.user ||
  !/^[a-f0-9-]{36}$/.test(values.user) ||
  !values.case ||
  !/^[A-Za-z0-9_-]{6,80}$/.test(values.case)
)
  throw new Error('Use --user UUID --case VERIFIED_CASE_REFERENCE; do not pass secrets');
const pool = new Pool(configuration('vega_dev', 'migrator'));
try {
  const identity = new IdentityService(
    pool,
    new Argon2PasswordHasher(),
    process.env.VEGA_SERVER === '1' ? serverMail() : new LocalSmtpMail(),
    {
      ...identityDefaults,
      publicOrigin: 'https://127.0.0.1:3443',
      csrfSecret: randomBytes(32).toString('hex'),
      ...(process.env.VEGA_SERVER === '1' ? serverIdentityConfig() : {}),
    },
  );
  await identity.recoverMfa(values.user, values.case);
  console.log('MFA recovery audited; sessions revoked; new enrollment required');
} finally {
  await pool.end();
}
