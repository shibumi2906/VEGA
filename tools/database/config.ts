import { fileURLToPath } from 'node:url';
import { localEnvironment } from '../dev/services.mjs';
import type { PoolConfig } from '../../packages/persistence/src/index.js';

export const workspaceRoot = fileURLToPath(new URL('../../', import.meta.url));
export const databases = [
  'vega_dev',
  'vega_test',
  'vega_migration_test',
  'vega_portability_test',
] as const;
export type Database = (typeof databases)[number];
export type Role = 'operator' | 'migrator' | 'app' | 'worker' | 'identity';

export function configuration(database: Database, role: Role): PoolConfig {
  if (!databases.includes(database))
    throw new Error('Local database is outside the VEGA allowlist');
  const secrets = localEnvironment();
  return {
    host: '127.0.0.1',
    port: 15432,
    database,
    user: `vega_${role}`,
    password: secrets[`VEGA_${role.toUpperCase()}_PASSWORD`],
    connectionTimeoutMillis: 5000,
    statement_timeout: 15000,
    application_name: 'vega-local-tooling',
    max: 2,
  };
}
