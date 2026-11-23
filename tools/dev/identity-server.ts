import { S3Storage } from '../../packages/platform/src/index.js';
import { localEnvironment } from './services.mjs';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createApplication } from '../../apps/api/dist/http/application.js';
import { Pool, Argon2PasswordHasher } from '../../packages/persistence/src/index.js';
import {
  IdentityService,
  identityDefaults,
  LocalSmtpMail,
} from '../../packages/application/dist/index.js';
import { configuration } from '../database/config.js';
import { localCertificate } from '../testing/tls.mjs';
import { GeminiImages } from '../../apps/worker/src/adapters/gemini-image.js';
mkdirSync('var/dev', { recursive: true });
try {
  writeFileSync('var/dev/csrf-secret', randomBytes(32).toString('hex'), { flag: 'wx' });
} catch (error) {
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error;
}
try {
  writeFileSync('var/dev/mfa-key', randomBytes(32).toString('hex'), { flag: 'wx' });
} catch (error) {
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error;
}
const pool = new Pool(configuration('vega_dev', 'identity'));
try {
  writeFileSync('var/dev/ai-credential-key', randomBytes(32).toString('hex'), {
    flag: 'wx',
    mode: 0o600,
  });
} catch (error) {
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error;
}
const contentPool = new Pool(configuration('vega_dev', 'app'));
const identity = new IdentityService(pool, new Argon2PasswordHasher(), new LocalSmtpMail(), {
  ...identityDefaults,
  localPasswordOnly: true,
  localWorkspace: true,
  mfaEncryptionKey: readFileSync('var/dev/mfa-key', 'utf8'),
  publicOrigin: 'https://127.0.0.1:3443',
  csrfSecret: readFileSync('var/dev/csrf-secret', 'utf8'),
});
const storage = new S3Storage(
  'http://127.0.0.1:19000',
  'vega-assets',
  'vega_local',
  localEnvironment().VEGA_OBJECT_PASSWORD!,
);
await storage.initialize();
const app = await createApplication({
  enableCreativeGeneration: true,
  geminiProviderFactory: (key) => new GeminiImages(key),
  aiCredentialEncryptionKey: readFileSync('var/dev/ai-credential-key', 'utf8'),
  storage,
  identity,
  contentPool,
  webDirectory: 'apps/web/dist',
  https: localCertificate(),
  ready: async () => {
    await pool.query('SELECT 1');
    return true;
  },
});
app.enableShutdownHooks();
app
  .getHttpAdapter()
  .getInstance()
  .addHook('onClose', async () => {
    await pool.end();
    await contentPool.end();
  });
await app.listen(3443, '127.0.0.1');
console.log(
  'Local HTTPS identity API ready at https://127.0.0.1:3443; certificate is for development only',
);
