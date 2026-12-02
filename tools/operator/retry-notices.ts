import { serverMail } from '../server/mail.js';
import { randomBytes } from 'node:crypto';
import { Pool, Argon2PasswordHasher } from '../../packages/persistence/src/index.js';
import {
  IdentityService,
  identityDefaults,
  LocalSmtpMail,
} from '../../packages/application/dist/index.js';
import { configuration } from '../database/config.js';
import { serverIdentityConfig } from '../server/config.js';
const pool = new Pool(configuration('vega_dev', 'identity'));
try {
  const service = new IdentityService(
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
  await service.retryNotifications();
  console.log('Non-secret notification retry finished');
} finally {
  await pool.end();
}
