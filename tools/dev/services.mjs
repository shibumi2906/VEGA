import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { resolve } from 'node:path';

export const workspaceRoot = fileURLToPath(new URL('../../', import.meta.url));
const envPath = fileURLToPath(new URL('../../var/dev/services.env', import.meta.url));
const envKeys = [
  'VEGA_OPERATOR_PASSWORD',
  'VEGA_MIGRATOR_PASSWORD',
  'VEGA_APP_PASSWORD',
  'VEGA_IDENTITY_PASSWORD',
  'VEGA_WORKER_PASSWORD',
  'VEGA_OBJECT_PASSWORD',
];

export function localEnvironment(create = false) {
  if (create) {
    mkdirSync(new URL('../../var/dev/', import.meta.url), { recursive: true });
    try {
      writeFileSync(
        envPath,
        envKeys.map((key) => `${key}=${randomBytes(32).toString('hex')}`).join('\n') + '\n',
        { flag: 'wx', mode: 0o600 },
      );
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  let env = parseEnv(readFileSync(envPath, 'utf8'));
  if (create && !env.VEGA_IDENTITY_PASSWORD) {
    appendFileSync(envPath, '\nVEGA_IDENTITY_PASSWORD=' + randomBytes(32).toString('hex') + '\n');
    env = parseEnv(readFileSync(envPath, 'utf8'));
  }
  for (const key of envKeys) {
    if (!/^[a-f0-9]{64}$/.test(env[key] ?? ''))
      throw new Error(
        `Invalid local credential field ${key}; existing data must keep its original credentials`,
      );
  }
  return env;
}

export function compose(args, { input, capture = false } = {}) {
  const result = spawnSync(
    'docker',
    [
      'compose',
      '--project-name',
      'vega-dev',
      '--env-file',
      envPath,
      '-f',
      'infra/compose/compose.dev.yaml',
      ...args,
    ],
    {
      cwd: workspaceRoot,
      windowsHide: true,
      encoding: 'utf8',
      input,
      stdio: capture
        ? ['pipe', 'pipe', 'pipe']
        : input === undefined
          ? 'inherit'
          : ['pipe', 'inherit', 'inherit'],
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(
      `VEGA compose ${args[0]} failed (${result.status})${capture ? ': ' + result.stderr : ''}`,
    );
  return result.stdout ?? '';
}

function main() {
  const action = process.argv[2];
  if (!['up', 'down', 'status'].includes(action))
    throw new Error('Use services.mjs up|down|status');
  localEnvironment(action === 'up');
  if (action === 'up') compose(['up', '-d', '--wait', '--wait-timeout', '90']);
  if (action === 'down') compose(['down']); // Intentionally no --volumes, no global prune.
  if (action === 'status') compose(['ps']);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main();
}
