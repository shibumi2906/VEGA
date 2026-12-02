import { serverMail } from '../server/mail.js';
import { parseArgs } from 'node:util';
import { randomBytes } from 'node:crypto';
import { Pool, Argon2PasswordHasher } from '../../packages/persistence/src/index.js';
import {
  IdentityService,
  identityDefaults,
  LocalSmtpMail,
} from '../../packages/application/dist/index.js';
import { configuration } from '../database/config.js';
import { serverIdentityConfig } from '../server/config.js';
const { values } = parseArgs({ options: { email: { type: 'string' } } });
if (!values.email)
  throw new Error('Use --email; no password or raw token is accepted in command arguments');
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
  const result = await identity.bootstrap(values.email);
  console.log({
    status: 'invitation_sent',
    invitationId: result.invitationId,
    transport:
      process.env.VEGA_SERVER === '1' ? (process.env.VEGA_MAIL_TRANSPORT ?? 'mailpit') : 'mailpit',
  });
} finally {
  await pool.end();
}
