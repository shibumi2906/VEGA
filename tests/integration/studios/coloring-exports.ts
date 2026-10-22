import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import {
  Coloring,
  ColoringExports,
  ComicExports,
  Comics,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { coloringTemplate } from '../../../packages/domain/dist/index.js';
import { ChromeStudioRenderer } from '../../../apps/worker/src/adapters/studio-export.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { visualFixture } from '../visual/bible.js';
export async function verifyColoringExports(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await visualFixture(pool, identity, actor, storage),
    coloring = new Coloring(f.rights),
    exports = new ColoringExports(coloring, f.bibles, new ChromeStudioRenderer()),
    artifacts = exports.artifacts;
  const d = coloringTemplate();
  d.widthMm = 100;
  d.heightMm = 150;
  d.objects.push({
    id: randomUUID(),
    path: 'M 25 30 L 75 30 L 75 100 L 25 100 Z',
    stroke: '#000000',
    fill: 'none',
    strokeMm: 0.5,
    colorNumber: '1',
  });
  const row = await coloring.save(actor, f.project.id, { document: d, expectedVersion: 0 });
  await assert.rejects(exports.create(actor, f.project.id, row.id, 'pdf'), /ACCESS_DENIED/);
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.export','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id],
    ),
  );
  await mkdir('artifacts/stage106', { recursive: true });
  for (const format of ['svg', 'png', 'pdf']) {
    const job = await exports.create(actor, f.project.id, row.id, format),
      claim = await artifacts.jobs.claim(actor, randomUUID());
    assert.equal(claim!.id, job.id);
    await artifacts.execute(actor, {
      id: job.id,
      workerId: claim!.lease_owner!,
      token: claim!.fencing_token,
    });
    const result = await artifacts.get(actor, job.id);
    assert.equal(result.state, 'completed');
    const bytes = Buffer.from(result.bytes!, 'base64');
    if (format === 'svg') {
      assert.match(bytes.toString(), /width="100mm" height="150mm"/);
      assert.match(bytes.toString(), /stroke-width="0.5"/);
      assert.doesNotMatch(bytes.toString(), /<script/);
    }
    if (format === 'png') {
      assert.ok(Math.abs(bytes.readUInt32BE(16) - (100 * 300) / 25.4) < 2);
      assert.ok(Math.abs(bytes.readUInt32BE(20) - (150 * 300) / 25.4) < 2);
      const phys = bytes.indexOf(Buffer.from('pHYs'));
      assert.equal(bytes.readUInt32BE(phys + 4), 11811);
    }
    await writeFile('artifacts/stage106/coloring.' + format, bytes);
    await writeFile(
      'artifacts/stage106/' + format + '.manifest.json',
      JSON.stringify(result.toolchain, null, 2),
    );
  }
  const overlay = structuredClone(d);
  overlay.overlays.push({
    id: randomUUID(),
    assetVersionId: f.asset.versionId,
    x: 30,
    y: 35,
    width: 30,
    height: 30,
    opacity: 0.2,
    alt: 'Synthetic original blue reference',
  });
  const raster = await coloring.save(actor, f.project.id, {
    document: overlay,
    expectedVersion: 0,
  });
  await assert.rejects(
    exports.create(actor, f.project.id, raster.id, 'svg'),
    /GEOMETRY_REVIEW_REQUIRED/,
  );
  const reviewed = await exports.create(
      actor,
      f.project.id,
      raster.id,
      'svg',
      'Manual review: synthetic raster regions and native pixel limitation checked',
    ),
    claim = await artifacts.jobs.claim(actor, randomUUID());
  assert.equal(claim!.id, reviewed.id);
  await artifacts.execute(actor, {
    id: reviewed.id,
    workerId: claim!.lease_owner!,
    token: claim!.fencing_token,
  });
  const result = await artifacts.get(actor, reviewed.id);
  assert.match(Buffer.from(result.bytes!, 'base64').toString(), /data:image\/png;base64,/);
  await writeFile('artifacts/stage106/overlay.svg', Buffer.from(result.bytes!, 'base64'));
  const latest = {
    ...(
      await f.works.projects.run(actor, (c) =>
        c.query('SELECT terms FROM license_versions WHERE id=$1', [f.license.id]),
      )
    ).rows[0].terms,
    status: 'revoked',
  };
  // Use actual rights service schema: remove the visual channel to revoke export permission.
  latest.channels = ['unrelated-channel'];
  await f.rights.license(actor, f.asset.versionId, latest);
  await assert.rejects(artifacts.get(actor, reviewed.id), /RIGHTS_BLOCKED/);
  assert.ok(new ComicExports(new Comics(f.bibles)));
}
