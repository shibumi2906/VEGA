import { Pool } from '../../packages/persistence/src/index.js';
import { localEnvironment } from '../dev/services.mjs';
import { configuration, databases } from './config.js';

const secrets = localEnvironment();
const admin = new Pool(configuration('vega_dev', 'operator'));
try {
  const client = await admin.connect();
  try {
    await client.query('BEGIN');
    for (const role of ['migrator', 'app', 'worker'] as const) {
      const name = `vega_${role}`;
      const password = secrets[`VEGA_${role.toUpperCase()}_PASSWORD`];
      if (!password || !/^[a-f0-9]{64}$/.test(password))
        throw new Error('Invalid locally generated credential');
      const found = await client.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [name]);
      // Identifiers are a fixed allowlist; password is validated generated hexadecimal, never user input.
      if (found.rowCount === 0)
        await client.query(
          `CREATE ROLE ${name} LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`,
        );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  for (const database of databases) {
    const pool = new Pool(configuration(database, 'operator'));
    try {
      await pool.query(`ALTER DATABASE ${database} OWNER TO vega_migrator`);
      await pool.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
      await pool.query('ALTER SCHEMA public OWNER TO vega_migrator');
      await pool.query('GRANT USAGE ON SCHEMA public TO vega_app, vega_worker');
    } finally {
      await pool.end();
    }
  }
  console.log('PASS: local migrator/app/worker roles bootstrapped; credentials not printed');
} finally {
  await admin.end();
}
