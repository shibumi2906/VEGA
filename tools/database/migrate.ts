import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Pool } from '../../packages/persistence/src/index.js';
import { configuration, databases, workspaceRoot, type Database } from './config.js';

export const MIGRATION_LOCK = 914917;
export async function migrate(
  pool: Pool,
  directory = resolve(workspaceRoot, 'database/migrations'),
) {
  const names = (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort();
  const prefixes = new Set<string>();
  const migrations = [];
  for (const name of names) {
    if (!/^\d{4}_[a-z0-9_]+\.sql$/.test(name) || prefixes.has(name.slice(0, 4)))
      throw new Error(`Invalid/duplicate migration sequence: ${name}`);
    prefixes.add(name.slice(0, 4));
    const bytes = await readFile(resolve(directory, name));
    migrations.push({
      name,
      sql: bytes.toString('utf8'),
      hash: createHash('sha256').update(bytes).digest('hex'),
    });
  }
  if (!migrations.length) throw new Error('No migration files');
  const client = await pool.connect();
  let locked = false;
  try {
    const identity = await client.query<{ current_user: string }>('SELECT current_user');
    if (identity.rows[0]?.current_user !== 'vega_migrator')
      throw new Error('Migrations require vega_migrator role');
    const lock = await client.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [MIGRATION_LOCK],
    );
    locked = lock.rows[0]?.locked === true;
    if (!locked) throw new Error('MIGRATIONS_BUSY: another migration runner holds the lock');
    await client.query('CREATE SCHEMA IF NOT EXISTS vega_migrations AUTHORIZATION vega_migrator');
    await client.query('REVOKE ALL ON SCHEMA vega_migrations FROM PUBLIC');
    await client.query(
      'CREATE TABLE IF NOT EXISTS vega_migrations.applied (filename text PRIMARY KEY, sha256 text NOT NULL CHECK (length(sha256)=64), applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const applied = await client.query<{ filename: string; sha256: string }>(
      'SELECT filename, sha256 FROM vega_migrations.applied ORDER BY filename',
    );
    const known = new Map(applied.rows.map((row) => [row.filename, row.sha256]));
    for (const row of applied.rows) {
      const file = migrations.find((item) => item.name === row.filename);
      if (!file || file.hash !== row.sha256)
        throw new Error(`MIGRATION_CHECKSUM_MISMATCH: ${row.filename}`);
    }
    let count = 0;
    for (const migration of migrations) {
      if (known.has(migration.name)) continue;
      // Prevent applying an earlier sequence after a later one has already shipped.
      if (applied.rows.some((row) => row.filename > migration.name))
        throw new Error(`OUT_OF_ORDER_MIGRATION: ${migration.name}`);
      await client.query('BEGIN');
      try {
        await client.query(migration.sql);
        await client.query('INSERT INTO vega_migrations.applied(filename,sha256) VALUES($1,$2)', [
          migration.name,
          migration.hash,
        ]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
      count += 1;
    }
    return { applied: count, previouslyApplied: applied.rowCount };
  } finally {
    try {
      if (locked) await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK]);
    } finally {
      client.release();
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs({ options: { database: { type: 'string', default: 'vega_dev' } } });
  if (!databases.includes(args.values.database as Database))
    throw new Error('Unsupported local database');
  const pool = new Pool(configuration(args.values.database as Database, 'migrator'));
  try {
    console.log(JSON.stringify(await migrate(pool)));
  } finally {
    await pool.end();
  }
}
