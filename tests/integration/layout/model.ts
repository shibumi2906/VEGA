import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  Layouts,
  Rights,
  Assets,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import {
  layoutTemplate,
  validateLayout,
  millimeters,
} from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { bookFixture } from '../books/model.js';
import { visualFixture } from '../visual/bible.js';
export async function layoutFixture(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await bookFixture(pool, identity, actor),
    service = new Layouts(new Rights(new Assets(f.works.projects, storage))),
    d = layoutTemplate(randomUUID),
    storyId = randomUUID();
  d.stories = [
    {
      id: storyId,
      blocks: [
        {
          id: randomUUID(),
          source: {
            kind: 'revision',
            projectId: f.project.id,
            workId: f.scope.workId,
            branchId: f.scope.branchId,
            revisionId: f.saved.id,
            nodeId: f.paragraph,
          },
          role: 'paragraph',
          paragraphStyleId: d.styles.paragraph[0]!.id,
          translationTargetId: null,
        },
      ],
    },
  ];
  d.spreads[0]!.pages[0]!.frames = [
    {
      id: randomUUID(),
      kind: 'text',
      x: 10,
      y: 15,
      width: 128,
      height: 170,
      z: 0,
      wrap: 'none',
      objectStyleId: d.styles.object[0]!.id,
      storyId,
      nextFrameId: null,
      assetVersionId: null,
    },
  ];
  const row = await service.save(actor, f.project.id, { document: d, expectedVersion: 0 });
  return { ...f, service, d, row };
}
export async function verifyLayoutModel(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await layoutFixture(pool, identity, actor, storage);
  assert.equal(millimeters(72, 'pt'), 25.4);
  assert.equal(millimeters(1, 'in'), 25.4);
  const bad = structuredClone(f.d);
  bad.size.width = -1;
  assert.throws(() => validateLayout(bad), /DIMENSION/);
  const foreign = await bookFixture(pool, identity, actor),
    wrong = structuredClone(f.d);
  wrong.stories[0]!.blocks[0]!.source.projectId = foreign.project.id;
  await assert.rejects(
    f.service.save(actor, f.project.id, { document: wrong, expectedVersion: 0 }),
    /PROJECT_INVALID/,
  );
  const image = await visualFixture(pool, identity, actor, storage),
    imageDoc = structuredClone(f.d),
    frame = imageDoc.spreads[0]!.pages[0]!.frames[0]!;
  frame.kind = 'image';
  frame.storyId = null;
  frame.assetVersionId = image.asset.versionId;
  await assert.rejects(
    f.service.save(actor, f.project.id, { document: imageDoc, expectedVersion: 0 }),
    /RESOURCE_SCOPE_INVALID/,
  );
  const lease = await f.service.lock(actor, f.project.id, f.row.id, 'acquire');
  const locked = await f.service.spreadLock(
      actor,
      f.project.id,
      f.row.id,
      f.d.spreads[0]!.id,
      true,
      lease.token,
    ),
    row = await f.service.get(actor, f.project.id, locked.id),
    changed = structuredClone(row.document);
  changed.spreads[0]!.pages[0]!.frames[0]!.width = 100;
  await assert.rejects(
    f.service.save(actor, f.project.id, {
      document: changed,
      documentId: row.document_id,
      expectedVersion: row.version,
      lockToken: lease.token,
    }),
    /SPREAD_LOCKED/,
  );
  const unlock = await f.service.spreadLock(
      actor,
      f.project.id,
      row.id,
      f.d.spreads[0]!.id,
      false,
      lease.token,
    ),
    working = await f.service.get(actor, f.project.id, unlock.id);
  working.document.spreads[0]!.pages[0]!.frames[0]!.height = 150;
  const saved = await f.service.save(actor, f.project.id, {
    document: working.document,
    documentId: working.document_id,
    expectedVersion: working.version,
    lockToken: lease.token,
  });
  assert.equal(saved.version, 4);
  assert.equal(
    (await f.service.get(actor, f.project.id, locked.id)).document.spreads[0]!.locked,
    true,
  );
  assert.equal((await f.service.get(actor, f.project.id, f.row.id)).canonical_hash, f.row.hash);
  const cyclic = structuredClone(f.d);
  cyclic.spreads[0]!.pages[0]!.frames[0]!.nextFrameId = cyclic.spreads[0]!.pages[0]!.frames[0]!.id;
  assert.throws(() => validateLayout(cyclic), /FLOW_CYCLE/);
}
