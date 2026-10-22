import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import {
  Products,
  ProductExports,
  RightsFindings,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { productTemplate } from '../../../packages/domain/dist/index.js';
import { ChromeStudioRenderer } from '../../../apps/worker/src/adapters/studio-export.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { visualFixture } from '../visual/bible.js';
export async function verifyProductExports(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await visualFixture(pool, identity, actor, storage),
    products = new Products(f.rights),
    exports = new ProductExports(products, f.bibles, new ChromeStudioRenderer()),
    findings = new RightsFindings(f.rights),
    d = productTemplate('sticker');
  d.objects.push({
    id: randomUUID(),
    kind: 'path',
    x: 20,
    y: 20,
    width: 60,
    height: 60,
    path: 'M 0 0 L 60 0 L 60 60 L 0 60 Z',
    text: '',
    font: 'DroidSansMono',
    fontSizeMm: 4,
    fill: '#19558c',
    stroke: '#000000',
    strokeMm: 0.5,
    assetVersionId: null,
    alt: '',
  });
  d.objects.push({
    ...d.objects[0]!,
    id: randomUUID(),
    kind: 'text',
    x: 20,
    y: 83,
    width: 65,
    height: 12,
    text: 'VEGA original',
    fontSizeMm: 4,
  });
  const row = await products.save(actor, f.project.id, { document: d, expectedVersion: 0 });
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.export','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id],
    ),
  );
  await mkdir('artifacts/stage108', { recursive: true });
  for (const format of ['svg', 'png', 'pdf']) {
    const job = await exports.create(actor, f.project.id, row.id, format),
      claim = await exports.artifacts.jobs.claim(actor, randomUUID());
    assert.equal(claim!.id, job.id);
    await exports.artifacts.execute(actor, {
      id: job.id,
      workerId: claim!.lease_owner!,
      token: claim!.fencing_token,
    });
    const result = await exports.artifacts.get(actor, job.id),
      bytes = Buffer.from(result.bytes!, 'base64');
    if (format === 'svg') {
      assert.match(bytes.toString(), /id="print-mask"/);
      assert.match(bytes.toString(), /id="cut-mask"/);
      assert.doesNotMatch(bytes.toString(), /MOCKUP/);
    }
    await writeFile('artifacts/stage108/product.' + format, bytes);
    await writeFile(
      'artifacts/stage108/' + format + '.manifest.json',
      JSON.stringify(result.toolchain, null, 2),
    );
  }
  const cmky = structuredClone(d);
  cmky.profile.icc = 'CMYK';
  const unsupported = await products.save(actor, f.project.id, {
    document: cmky,
    expectedVersion: 0,
  });
  await assert.rejects(
    exports.create(actor, f.project.id, unsupported.id, 'pdf'),
    /ICC_UNSUPPORTED/,
  );
  const finding = await findings.compare(actor, f.project.id, f.asset.versionId, f.asset.versionId);
  assert.equal(finding.hammingDistance, 0);
  assert.equal(finding.legalConclusion, false);
  assert.equal(finding.notificationsSent, 0);
  await findings.review(
    actor,
    f.project.id,
    finding.id,
    'uncertain',
    'Identical source pixels; no legal inference',
  );
  assert.equal((await findings.get(actor, f.project.id, finding.id)).reviews.length, 1);
  await writeFile(
    'artifacts/stage108/finding.json',
    JSON.stringify(await findings.get(actor, f.project.id, finding.id), null, 2),
  );
  const foreign = await f.works.projects.create(actor, {
    name: 'Other project',
    approverUserId: actor.userId,
    rightsHolder: { kind: 'person', name: 'Synthetic' },
  });
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.write','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, foreign.id],
    ),
  );
  await assert.rejects(
    findings.compare(actor, foreign.id, f.asset.versionId, f.asset.versionId),
    /SCOPE_INVALID/,
  );
}
