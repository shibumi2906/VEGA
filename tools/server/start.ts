import { Pool, Argon2PasswordHasher } from '../../packages/persistence/src/index.js';
import { IdentityService } from '../../packages/application/dist/index.js';
import { serverMail } from './mail.js';
import { createApplication } from '../../apps/api/dist/http/application.js';
import { GeminiImages } from '../../apps/worker/src/adapters/gemini-image.js';
import { configuration } from '../database/config.js';
import { serverConfig, serverIdentityConfig, serverSecrets, serverStorage } from './config.js';

const config = serverConfig();
const secrets = serverSecrets();
const mail = serverMail();
const pool = new Pool(configuration('vega_dev', 'identity'));
const contentPool = new Pool(configuration('vega_dev', 'app'));
try {
  const storage = serverStorage();
  await storage.initialize();
  const identity = new IdentityService(
    pool,
    new Argon2PasswordHasher(),
    mail,
    serverIdentityConfig(),
  );
  const app = await createApplication({
    identity,
    contentPool,
    storage,
    webDirectory: 'apps/web/dist',
    enableCreativeGeneration: true,
    geminiProviderFactory: (key) => new GeminiImages(key),
    aiCredentialEncryptionKey: secrets.aiCredentialEncryptionKey,
    trustedLoopbackProxy: true,
    ready: async () => {
      await Promise.all([pool.query('SELECT 1'), contentPool.query('SELECT 1')]);
      const response = await fetch('http://127.0.0.1:19000/minio/health/ready', {
        signal: AbortSignal.timeout(3000),
      });
      return response.ok;
    },
  });
  const server = app.getHttpAdapter().getInstance();
  server.addHook('onResponse', async (request, reply) => {
    // Never log URLs (which may contain tokens), headers, payloads or exception messages.
    console.log(
      JSON.stringify({
        event: 'http',
        method: request.method,
        route: request.routeOptions.url ?? 'unknown',
        status: reply.statusCode,
        correlationId: reply.getHeader('x-correlation-id'),
        durationMs: reply.elapsedTime,
      }),
    );
  });
  server.addHook('onClose', async () => {
    await Promise.all([pool.end(), contentPool.end()]);
  });
  app.enableShutdownHooks();
  await app.listen(config.port, config.host);
  console.log(JSON.stringify({ event: 'server_started', publicOrigin: config.publicOrigin }));
} catch {
  await Promise.all([pool.end(), contentPool.end()]);
  console.error('SERVER_START_FAILED: check server configuration, dependencies and migrations');
  process.exitCode = 1;
}
