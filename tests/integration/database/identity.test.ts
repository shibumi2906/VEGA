import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Pool } from '../../../packages/persistence/src/index.js';
import { Argon2PasswordHasher } from '../../../packages/persistence/src/identity/password.js';
import { configuration } from '../../../tools/database/config.js';
import { migrate } from '../../../tools/database/migrate.js';
test('identity database invariants and credential privilege separation', async () => {
  const owner = new Pool(configuration('vega_test', 'migrator'));
  const app = new Pool(configuration('vega_test', 'identity'));
  try {
    await migrate(owner);
    const org = randomUUID(),
      other = randomUUID(),
      user = randomUUID();
    await owner.query('INSERT INTO organizations(id,name) VALUES($1,$3),($2,$3)', [
      org,
      other,
      'Synthetic identity test',
    ]);
    const email = `synthetic-${randomUUID()}@vega.test`;
    await app.query(
      "INSERT INTO users(id,organization_id,email,state) VALUES($1,$2,$3,'invited')",
      [user, org, email],
    );
    await assert.rejects(
      app.query("INSERT INTO users(id,organization_id,email,state) VALUES($1,$2,$3,'invited')", [
        randomUUID(),
        org,
        email.toUpperCase(),
      ]),
      /unique/,
    );
    await assert.rejects(
      app.query(
        "INSERT INTO memberships(id,organization_id,user_id,role,state) VALUES($1,$2,$3,'member','active')",
        [randomUUID(), other, user],
      ),
      /foreign key/,
    );
    await assert.rejects(
      app.query('SELECT password_hash FROM identity_private.password_credentials'),
      /permission denied/,
    );
    const row = (await app.query('SELECT * FROM users WHERE id=$1', [user])).rows[0];
    assert.equal(row.password_hash, undefined);
  } finally {
    await app.end();
    await owner.end();
  }
});
test('real Argon2id hash, random salt, wrong password and malformed hash', async () => {
  const hasher = new Argon2PasswordHasher();
  const password = 'Synthetic password only 17';
  const start = performance.now();
  const first = await hasher.hash(password);
  const second = await hasher.hash(password);
  assert.notEqual(first, second);
  assert.ok(await hasher.verify(first, password));
  assert.equal(await hasher.verify(first, 'wrong'), false);
  assert.equal(await hasher.verify('malformed', password), false);
  await assert.rejects(hasher.hash('short'));
  console.log({
    algorithm: 'Argon2id',
    memory_kib: 65536,
    passes: 3,
    parallelism: 1,
    hash_verify_suite_ms: performance.now() - start,
  });
});
