import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { before, after, test } from 'node:test';
import { Pool, UnitOfWork } from '../../../packages/persistence/src/index.js';
import { configuration, workspaceRoot } from '../../../tools/database/config.js';
import { migrate, MIGRATION_LOCK } from '../../../tools/database/migrate.js';

const migrator = new Pool(configuration('vega_migration_test', 'migrator'));
const app = new Pool({ ...configuration('vega_migration_test', 'app'), max: 1 });
const worker = new Pool(configuration('vega_migration_test', 'worker'));
let baselineDirectory: string;
const fixtureBase = resolve(workspaceRoot, 'artifacts/stage-9');
const fixtures: string[] = [];
const context = {
  organizationId: '00000000-0000-4000-8000-000000000001',
  actorId: '00000000-0000-4000-8000-000000000002',
};

async function migrationFixture() {
  const directory = await mkdtemp(resolve(fixtureBase, 'migrations-'));
  fixtures.push(directory);
  const baseline = await readFile(resolve(workspaceRoot, 'database/migrations/0001_platform.sql'));
  await writeFile(resolve(directory, '0001_platform.sql'), baseline);
  return directory;
}

before(async () => {
  await mkdir(fixtureBase, { recursive: true });
  const identity = await migrator.query<{ db: string }>('SELECT current_database() AS db');
  assert.equal(
    identity.rows[0]?.db,
    'vega_migration_test',
    'Destructive fixture setup is only allowed in the disposable test DB',
  );
  // Exact test-only schema/table allowlist; do not touch vega_dev or unrelated objects.
  await migrator.query(
    'DROP SCHEMA IF EXISTS vega_test_harness CASCADE; DROP SCHEMA IF EXISTS vega_migrations CASCADE; DROP TABLE IF EXISTS public.platform_metadata',
  );
  baselineDirectory = await migrationFixture();
});

after(async () => {
  await Promise.all([app.end(), worker.end(), migrator.end()]);
  for (const directory of fixtures) {
    if (dirname(resolve(directory)) !== fixtureBase)
      throw new Error('Fixture cleanup escaped artifacts/stage-9');
    await rm(directory, { recursive: true, force: true });
  }
});

test('empty database migrates; repeating applies nothing', async () => {
  assert.deepEqual(await migrate(migrator, baselineDirectory), {
    applied: 1,
    previouslyApplied: 0,
  });
  assert.deepEqual(await migrate(migrator, baselineDirectory), {
    applied: 0,
    previouslyApplied: 1,
  });
  assert.equal(
    (await app.query('SELECT value FROM public.platform_metadata WHERE key=$1', ['schema'])).rows[0]
      .value.version,
    1,
  );
});

test('changed migration checksum is rejected before writing', async () => {
  const directory = await migrationFixture();
  const path = resolve(directory, '0001_platform.sql');
  await writeFile(path, (await readFile(path, 'utf8')) + '\n-- modified fixture\n');
  await assert.rejects(migrate(migrator, directory), /MIGRATION_CHECKSUM_MISMATCH/);
  assert.equal(
    (await migrator.query('SELECT count(*)::int AS n FROM vega_migrations.applied')).rows[0].n,
    1,
  );
});

test('second runner is rejected while the advisory lock is held', async () => {
  const holder = await migrator.connect();
  try {
    await holder.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK]);
    await assert.rejects(migrate(migrator, baselineDirectory), /MIGRATIONS_BUSY/);
  } finally {
    await holder.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK]);
    holder.release();
  }
  assert.equal((await migrate(migrator, baselineDirectory)).applied, 0);
});

test('failed migration rolls back DDL and does not write its ledger row', async () => {
  const directory = await migrationFixture();
  await writeFile(
    resolve(directory, '0002_failure.sql'),
    'CREATE TABLE public.failed_probe(id int); SELECT * FROM public.deliberately_absent_table;',
  );
  await assert.rejects(migrate(migrator, directory), { code: '42P01' });
  assert.equal(
    (await migrator.query("SELECT to_regclass('public.failed_probe') AS t")).rows[0].t,
    null,
  );
  assert.equal(
    (await migrator.query('SELECT count(*)::int AS n FROM vega_migrations.applied')).rows[0].n,
    1,
  );
});

test('app/worker cannot create tables or modify the migration ledger', async () => {
  for (const pool of [app, worker]) {
    const role = (
      await pool.query(
        'SELECT rolsuper,rolcreatedb,rolcreaterole,rolbypassrls FROM pg_roles WHERE rolname=current_user',
      )
    ).rows[0];
    assert.deepEqual(role, {
      rolsuper: false,
      rolcreatedb: false,
      rolcreaterole: false,
      rolbypassrls: false,
    });
    await assert.rejects(pool.query('CREATE TABLE public.unauthorized_probe(id int)'), {
      code: '42501',
    });
    await assert.rejects(pool.query('UPDATE vega_migrations.applied SET sha256=sha256'), {
      code: '42501',
    });
    await assert.rejects(
      pool.query("INSERT INTO public.platform_metadata VALUES('unauthorized','{}')"),
      { code: '42501' },
    );
  }
  await assert.rejects(migrate(app), /require vega_migrator/);
});

test('UnitOfWork commits, rolls back and clears context before pooled reuse', async () => {
  await migrator.query(
    'CREATE SCHEMA vega_test_harness; CREATE TABLE vega_test_harness.probe(id uuid PRIMARY KEY,value text NOT NULL); GRANT USAGE ON SCHEMA vega_test_harness TO vega_app; GRANT SELECT,INSERT ON vega_test_harness.probe TO vega_app',
  );
  const uow = new UnitOfWork(app);
  const committed = randomUUID();
  await uow.run(context, async (client) => {
    const settings = await client.query("SELECT current_setting('vega.organization_id') AS org");
    assert.equal(settings.rows[0].org, context.organizationId);
    await client.query('INSERT INTO vega_test_harness.probe VALUES($1,$2)', [
      committed,
      'committed',
    ]);
  });
  assert.equal(
    (
      await app.query('SELECT count(*)::int AS n FROM vega_test_harness.probe WHERE id=$1', [
        committed,
      ])
    ).rows[0].n,
    1,
  );
  const failed = randomUUID();
  await assert.rejects(
    uow.run(context, async (client) => {
      await client.query('INSERT INTO vega_test_harness.probe VALUES($1,$2)', [
        failed,
        'must roll back',
      ]);
      throw new Error('forced failure');
    }),
    /forced failure/,
  );
  assert.equal(
    (
      await app.query('SELECT count(*)::int AS n FROM vega_test_harness.probe WHERE id=$1', [
        failed,
      ])
    ).rows[0].n,
    0,
  );
  const settings = (
    await app.query(
      "SELECT current_setting('vega.organization_id', true) AS org, current_setting('vega.actor_id', true) AS actor",
    )
  ).rows[0];
  assert.ok(settings.org === null || settings.org === '');
  assert.ok(settings.actor === null || settings.actor === '');
  await assert.rejects(
    uow.run({ ...context, organizationId: 'invalid' }, async () => undefined),
    /trusted UUID/,
  );
});

test('lost transaction connection is discarded and the pool remains usable', async () => {
  const uow = new UnitOfWork(app);
  await assert.rejects(
    uow.run(context, async (client) => {
      await client.query('SELECT pg_terminate_backend(pg_backend_pid())');
    }),
    AggregateError,
  );
  assert.equal((await app.query('SELECT 1 AS value')).rows[0].value, 1);
});
