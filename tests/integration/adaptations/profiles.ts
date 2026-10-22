import assert from 'node:assert/strict';
import {
  Adaptations,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type {
  CreativeMandate,
  FormatProfile,
  VersionRef,
} from '../../../packages/domain/dist/index.js';
import { directorFixture } from '../director/model.js';
export async function adaptationFixture(pool: Pool, identity: IdentityService, actor: Actor) {
  const f = await directorFixture(pool, identity, actor),
    adaptations = new Adaptations(f.works);
  const refs: VersionRef[] = f.document.scenes.map((s) => ({
    kind: 'revision',
    projectId: f.project.id,
    workId: f.scope.workId,
    branchId: f.scope.branchId,
    revisionId: f.source.id,
    nodeId: s.id,
  }));
  const profile: FormatProfile = {
    schemaVersion: 1,
    format: 'book',
    audience: 'Adult',
    locale: 'ru-RU',
    constraints: ['No copied characters'],
    style: 'Original',
  };
  const mandate: CreativeMandate = {
    schemaVersion: 1,
    sources: refs,
    required: ['Keeper'],
    forbidden: ['copied hero'],
    allowedChanges: ['Change pacing'],
    strict: true,
    checkpoints: ['facts review'],
    knownFacts: ['A keeper listens'],
  };
  const saved = await adaptations.create(actor, f.project.id, { profile, mandate });
  return {
    ...f,
    adaptations,
    profile,
    mandate,
    profileId: saved.id,
    adaptationId: saved.adaptationId,
    refs,
  };
}
export async function verifyAdaptationProfiles(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
) {
  const f = await adaptationFixture(pool, identity, actor),
    loaded = await f.adaptations.get(actor, f.project.id, f.profileId);
  assert.deepEqual(loaded.mandate.sources, f.refs);
  const result = await f.adaptations.check(actor, f.project.id, f.profileId, {
    text: 'Keeper learns a secret',
    facts: ['New planet'],
    confirmedCheckpoints: [],
  });
  assert.deepEqual(
    result.issues.map((i) => i.code),
    ['new_fact_proposed', 'checkpoint_required'],
  );
  assert.equal(result.canonChanged, false);
  const next = await f.adaptations.create(actor, f.project.id, {
    profile: { ...f.profile, locale: 'en-US' },
    mandate: f.mandate,
    adaptationId: f.adaptationId,
    expectedVersion: 1,
  });
  assert.equal(next.version, 2);
  assert.equal((await f.adaptations.get(actor, f.project.id, f.profileId)).profile.locale, 'ru-RU');
  const bad = structuredClone(f.mandate);
  (bad.sources[0] as { revisionId: string }).revisionId = 'HEAD';
  await assert.rejects(
    async () => f.adaptations.create(actor, f.project.id, { profile: f.profile, mandate: bad }),
    /EXACT_REF/,
  );
  const other = await directorFixture(pool, identity, actor);
  await assert.rejects(
    f.adaptations.create(actor, other.project.id, { profile: f.profile, mandate: f.mandate }),
    /PROJECT_INVALID/,
  );
  await assert.rejects(
    f.works.projects.run(actor, (c) =>
      c.query('UPDATE adaptation_profiles SET profile=$2 WHERE id=$1', [f.profileId, '{}']),
    ),
    /permission denied|immutable/,
  );
  assert.equal(
    (
      await f.works.projects.run(actor, (c) =>
        c.query('SELECT count(*)::int n FROM canon_approvals WHERE project_id=$1', [f.project.id]),
      )
    ).rows[0].n,
    0,
  );
}
