import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  Storyboards,
  Assets,
  Rights,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { StoryboardDocument } from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { directorFixture } from '../director/model.js';
export async function storyboardFixture(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await directorFixture(pool, identity, actor),
    saved = await f.director.save(actor, f.scope, f.document, 0);
  const service = new Storyboards(new Rights(new Assets(f.works.projects, storage)));
  const d: StoryboardDocument = {
    schemaVersion: 1,
    title: 'Original board',
    panels: [
      {
        id: randomUUID(),
        source: {
          kind: 'director',
          projectId: f.project.id,
          workId: f.scope.workId,
          branchId: f.scope.branchId,
          revisionId: saved.id,
          fragmentId: saved.document.scenes[0]!.shots[0]!.id,
        },
        description: 'The keeper follows an original signal. '.repeat(8),
        camera: 'Wide / static',
        durationMs: 1000,
        location: 'Lab',
        characters: ['Keeper'],
        vfx: 'None',
        imageVersionId: null,
        notes: 'Original placeholder, not final animation',
      },
    ],
  };
  return { ...f, service, d, saved };
}
export async function verifyStoryboards(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await storyboardFixture(pool, identity, actor, storage),
    first = await f.service.save(actor, f.project.id, { document: f.d, expectedVersion: 0 });
  let row = await f.service.get(actor, f.project.id, first.id);
  assert.deepEqual(row.stale, []);
  assert.equal(row.rows[0]!.startMs, 0);
  assert.equal(row.rows[0]!.endMs, 1000);
  assert.ok(row.coverage[f.saved.id]!.some((s) => !s.covered));
  await assert.rejects(
    f.service.save(actor, f.project.id, {
      document: f.d,
      documentId: first.documentId,
      expectedVersion: 0,
    }),
    /VERSION_CONFLICT/,
  );
  const bad = structuredClone(f.d);
  bad.panels[0]!.source.fragmentId = randomUUID();
  await assert.rejects(
    f.service.save(actor, f.project.id, { document: bad, expectedVersion: 0 }),
    /FRAGMENT_INVALID/,
  );
  const changed = structuredClone(f.saved.document);
  changed.scenes[0]!.shots[0]!.action = 'Changed exact shot';
  await f.director.save(actor, f.scope, changed, 1);
  row = await f.service.get(actor, f.project.id, first.id);
  assert.deepEqual(row.stale, [f.d.panels[0]!.id]);
  assert.equal(row.document.panels[0]!.description, f.d.panels[0]!.description);
  const next = structuredClone(f.d);
  next.panels.push({ ...structuredClone(next.panels[0]!), id: randomUUID(), durationMs: 2000 });
  next.panels.reverse();
  const second = await f.service.save(actor, f.project.id, {
    document: next,
    documentId: first.documentId,
    expectedVersion: 1,
  });
  row = await f.service.get(actor, f.project.id, second.id);
  assert.equal(row.rows[1]!.startMs, 2000);
  assert.equal(row.version, 2);
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,work_id,created_by) VALUES($1,$2,'user',$3,'works.read','deny',$4,$5,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id, f.scope.workId],
    ),
  );
  await assert.rejects(f.service.get(actor, f.project.id, first.id), /ACCESS_DENIED/);
  assert.equal((await f.service.list(actor, f.project.id)).items.length, 0);
}
