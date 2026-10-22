import assert from 'node:assert/strict';
import {
  MediaProfiles,
  MediaTimelines,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { mediaStyleTemplate, type MediaTimeline } from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { mediaFixture } from './sources.js';
export async function verifyMediaProfiles(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await mediaFixture(pool, identity, actor, storage),
    timelines = new MediaTimelines(f.sources),
    profiles = new MediaProfiles(timelines);
  const d: MediaTimeline = {
    schemaVersion: 1,
    title: 'Plan source',
    storyboardRevisionId: null,
    fps: { numerator: 24, denominator: 1 },
    durationFrames: 24,
    tracks: [],
    markers: [],
    notes: '',
  };
  const t = await timelines.save(actor, f.project.id, { document: d, expectedVersion: 0 });
  const source = await f.add('video');
  const license = await f.works.projects.run(
    actor,
    async (c) =>
      (
        await c.query(
          'SELECT id,terms FROM license_versions WHERE asset_version_id=$1 ORDER BY version DESC LIMIT 1',
          [source.asset!.versionId],
        )
      ).rows[0],
  );
  for (const kind of ['animation', 'anime', 'k-pop'] as const) {
    const p = mediaStyleTemplate(kind);
    p.references = [
      {
        assetVersionId: source.asset!.versionId,
        licenseVersionId: license.id,
        purpose: 'Original source, AI not licensed',
      },
    ];
    const first = await profiles.save(actor, f.project.id, { document: p, expectedVersion: 0 }),
      a = await profiles.plan(actor, f.project.id, first.id, t.id);
    p.motion.intensity = 0.9;
    p.editing.cutFrames = 24;
    const next = await profiles.save(actor, f.project.id, {
        document: p,
        documentId: first.documentId,
        expectedVersion: 1,
      }),
      b = await profiles.plan(actor, f.project.id, next.id, t.id);
    assert.notEqual(a.profileHash, b.profileHash);
    assert.notEqual(a.parameters.motion.intensity, b.parameters.motion.intensity);
    assert.deepEqual(a.sourceRights, b.sourceRights);
    assert.equal(b.sourceRights[0]!.aiAllowed, false);
    assert.equal(b.realAdapterEnabled, false);
    assert.equal(
      (await profiles.get(actor, f.project.id, first.id)).document.motion.intensity,
      0.5,
    );
  }
  const invalid = mediaStyleTemplate('k-pop');
  invalid.choreography = [];
  await assert.rejects(
    profiles.save(actor, f.project.id, { document: invalid, expectedVersion: 0 }),
    /KPOP_STRUCTURE_REQUIRED/,
  );
  const extra = { ...mediaStyleTemplate('anime'), rightsType: 'owned' };
  await assert.rejects(
    profiles.save(actor, f.project.id, { document: extra, expectedVersion: 0 }),
    /STYLE_INVALID/,
  );
}
