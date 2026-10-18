import assert from 'node:assert/strict';
import {
  Events,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { LicenseEvent, Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { verifyRights } from './rights.js';
export async function verifyEvents(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await verifyRights(pool, identity, actor, storage),
    events = new Events(pool),
    all = (await events.pending(actor)).filter(
      (e): e is LicenseEvent =>
        e.type === 'rights.license.created' && e.aggregate_id === f.asset.versionId,
    );
  assert.equal(all.length, 2);
  const first = all[0]!,
    second = all[1]!;
  assert.equal((await events.consume(actor, second, 'reordered')).outcome, 'gap');
  assert.equal((await events.consume(actor, first, 'reordered')).outcome, 'applied');
  assert.equal((await events.consume(actor, first, 'reordered')).outcome, 'duplicate');
  assert.equal((await events.consume(actor, second, 'reordered')).outcome, 'applied');
  await assert.rejects(
    events.dispatch(actor, async () => {
      throw new Error('crash before publish');
    }),
    /crash before publish/,
  );
  await assert.rejects(
    events.dispatch(actor, async (e) => {
      await events.consume(actor, e);
      throw new Error('crash after publish');
    }),
    /crash after publish/,
  );
  const pending = (await events.pending(actor)).find((e) => e.id === first.id)!;
  assert.deepEqual(pending, first);
  await events.dispatch(actor, async (e) => {
    assert.notEqual((await events.consume(actor, e)).outcome, 'gap');
  });
  const metrics = (await events.metrics(actor)) as { pending: number };
  assert.equal(metrics.pending, 0);
  const count = await f.rights.uploads.projects.run(actor, (c) =>
    c.query('SELECT effect_count FROM license_projection WHERE consumer=$1 AND aggregate_id=$2', [
      'license-index',
      f.asset.versionId,
    ]),
  );
  assert.equal(count.rows[0].effect_count, 2);
  const audit = await f.rights.uploads.projects.run(actor, (c) =>
    c.query(
      "SELECT count(*)::int AS n FROM audit_events WHERE target_kind='license' AND target_id=ANY($1::uuid[])",
      [all.map((e) => e.payload.licenseId)],
    ),
  );
  assert.equal(audit.rows[0].n, 2);
  await assert.rejects(
    f.rights.uploads.projects.run(actor, async (c) => {
      await c.query(
        'INSERT INTO license_versions(id,organization_id,project_id,asset_version_id,version,terms) SELECT gen_random_uuid(),organization_id,project_id,asset_version_id,3,terms FROM license_versions WHERE id=$1',
        [first.payload.licenseId],
      );
      throw new Error('business rollback');
    }),
    /business rollback/,
  );
  assert.equal((await events.pending(actor)).length, 0);
}
