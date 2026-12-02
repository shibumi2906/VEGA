import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { localEnvironment } from '../dev/services.mjs';
import { S3Storage } from '../../packages/platform/src/index.js';
import { identityDefaults } from '../../packages/application/dist/index.js';

export function serverConfig(env: NodeJS.ProcessEnv = process.env) {
  const publicOrigin = env.VEGA_PUBLIC_ORIGIN ?? '';
  let origin: URL;
  try {
    origin = new URL(publicOrigin);
  } catch {
    throw new Error('VEGA_PUBLIC_ORIGIN must be an HTTPS origin, e.g. https://vega.example.org');
  }
  if (
    origin.origin !== publicOrigin ||
    origin.protocol !== 'https:' ||
    origin.username ||
    origin.password
  )
    throw new Error('VEGA_PUBLIC_ORIGIN must be an HTTPS origin without a path or credentials');
  const port = Number(env.VEGA_PORT ?? '3000');
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('VEGA_PORT must be an integer between 1 and 65535');
  return { publicOrigin, port, host: '127.0.0.1' as const };
}

// One-host installation: retain the existing DB roles, volumes and encrypted credentials.
// Secrets are deliberately stable across restarts; only the explicit init command creates them.
export function initializeServerSecrets() {
  mkdirSync('var/dev', { recursive: true, mode: 0o700 });
  for (const name of ['csrf-secret', 'mfa-key', 'ai-credential-key']) {
    try {
      writeFileSync(resolve('var/dev', name), randomBytes(32).toString('hex'), {
        flag: 'wx',
        mode: 0o600,
      });
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error;
    }
  }
  serverSecrets();
}

export function serverSecrets() {
  const secret = (name: string) => {
    const value = readFileSync(resolve('var/dev', name), 'utf8').trim();
    if (!/^[a-f0-9]{64}$/i.test(value)) throw new Error('Invalid server secret: ' + name);
    return value;
  };
  return {
    csrfSecret: secret('csrf-secret'),
    mfaEncryptionKey: secret('mfa-key'),
    aiCredentialEncryptionKey: secret('ai-credential-key'),
  };
}

export function serverIdentityConfig() {
  const { publicOrigin } = serverConfig();
  const { csrfSecret, mfaEncryptionKey } = serverSecrets();
  return { ...identityDefaults, publicOrigin, csrfSecret, mfaEncryptionKey };
}

export function serverStorage() {
  return new S3Storage(
    'http://127.0.0.1:19000',
    'vega-assets',
    'vega_local',
    localEnvironment().VEGA_OBJECT_PASSWORD!,
  );
}
