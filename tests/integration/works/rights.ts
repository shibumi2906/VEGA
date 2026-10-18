import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  Rights,
  AssetScanner,
  DockerScanner,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { WorksRepository, type Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { verifyUploads } from './uploads.js';
export async function verifyRights(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await verifyUploads(pool, identity, actor, storage);
  await new AssetScanner(f.assets, new DockerScanner()).scan(actor, f.upload.id);
  const rights = new Rights(f.assets),
    asset = await rights.addAsset(actor, f.upload.id, 'Own asset', { source: 'own' });
  const terms = {
    holder: { kind: 'person' as const, name: 'Owner' },
    territories: ['IL'],
    channels: ['print'],
    ai: false,
    validFrom: '2020-01-01T00:00:00Z',
    validUntil: '2021-01-01T00:00:00Z',
    basis: 'owned' as const,
  };
  const old = await rights.license(actor, asset.versionId, terms);
  const next = await rights.license(actor, asset.versionId, {
    ...terms,
    validUntil: '2099-01-01T00:00:00Z',
  });
  assert.notEqual(old.id, next.id);
  const scope = await f.assets.projects.run(actor, (c) =>
    new WorksRepository().create(c, actor.organizationId, f.projectId, 'Usage'),
  );
  const revision = await f.assets.projects.run(actor, (c) =>
    new WorksRepository().snapshot(c, scope, null, [
      { id: randomUUID(), parentId: null, kind: 'root', position: 0, data: {} },
    ]),
  );
  const context = { territory: 'US', channel: 'web', ai: true, at: '2026-10-18T12:00:00Z' };
  const blocked = await rights.usage(
    actor,
    asset.versionId,
    scope.workId,
    revision.id,
    context,
    old.id,
  );
  assert.deepEqual(blocked.blockers, [
    'LICENSE_EXPIRED_OR_NOT_STARTED',
    'TERRITORY_RESTRICTED',
    'CHANNEL_RESTRICTED',
    'AI_USE_RESTRICTED',
  ]);
  assert.equal(
    (
      await rights.usage(
        actor,
        asset.versionId,
        scope.workId,
        revision.id,
        { ...context, territory: 'IL', channel: 'print', ai: false },
        next.id,
      )
    ).releaseAllowed,
    true,
  );
  assert.deepEqual(
    (await rights.usage(actor, asset.versionId, scope.workId, revision.id, context, null)).blockers,
    ['RIGHTS_UNKNOWN'],
  );
  const saved = await f.assets.projects.run(actor, (c) =>
    c.query('SELECT terms FROM license_versions WHERE id=$1', [old.id]),
  );
  assert.deepEqual(saved.rows[0].terms, terms);
  await assert.rejects(
    f.assets.projects.run(actor, (c) =>
      c.query('UPDATE license_versions SET terms=$2 WHERE id=$1', [old.id, JSON.stringify({})]),
    ),
    /permission denied/,
  );
  assert.equal((await rights.list(actor, f.projectId, 'Own')).items.length, 1);
  return { rights, asset, projectId: f.projectId, uploadId: f.upload.id };
}
