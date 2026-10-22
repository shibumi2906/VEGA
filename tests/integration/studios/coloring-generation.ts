import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile, mkdir } from 'node:fs/promises';
import {
  Coloring,
  ColoringGeneration,
  VisualGeneration,
  AiService,
  JobRecovery,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import {
  coloringTemplate,
  coloringPreflight,
  type ColoringDocument,
} from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { visualFixture } from '../visual/bible.js';
export async function coloringGenerationFixture(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await visualFixture(pool, identity, actor, storage),
    ai = new AiService(f.works),
    coloring = new Coloring(f.rights),
    generation = new ColoringGeneration(coloring, new VisualGeneration(ai, f.bibles));
  await ai.configure(actor, ['coloring.lineart-fake-1']);
  await ai.budget.configure(actor, f.project.id, '1000000', 'USD');
  f.document.boards[0]!.refs[0]!.licenseVersionId = f.license.id;
  const bible = await f.bibles.save(actor, f.project.id, {
    document: f.document,
    expectedVersion: 0,
  });
  await f.bibles.approve(actor, f.project.id, bible.id, bible.hash);
  return { ...f, ai, coloring, generation, bible };
}
export async function verifyColoringGeneration(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await coloringGenerationFixture(pool, identity, actor, storage),
    d = coloringTemplate();
  const q = await f.ai.budget.quote(
    actor,
    f.project.id,
    'coloring.lineart-fake-1',
    'coloring.lineart',
    1,
  );
  const input = {
    quoteId: q.id,
    sourceVersionId: f.asset.versionId,
    bibleVersionId: f.bible.id,
    seed: 3,
    document: d,
  };
  const job = await f.generation.create(actor, f.project.id, input),
    claim = await f.ai.jobs.claim(actor, randomUUID());
  assert.equal(claim!.id, job.id);
  const result = await f.generation.execute(actor, {
    id: job.id,
    workerId: claim!.lease_owner!,
    token: claim!.fencing_token,
  });
  assert.equal(result.fake, true);
  assert.equal(result.costMicros, '0');
  assert.deepEqual(result.issues, []);
  const row = await f.coloring.get(actor, f.project.id, result.resultId);
  assert.equal(row.document.profile.ageMin, 5);
  assert.equal(row.document.objects.length, 1);
  assert.equal((await f.generation.get(actor, job.id)).decision, 'proposed');
  const bad: ColoringDocument = structuredClone(row.document);
  bad.objects[0]!.path = 'M 30 40 L 31 40 L 31 100';
  bad.objects[0]!.strokeMm = 0.05;
  const issues = coloringPreflight(bad);
  for (const code of ['OPEN_REGION', 'LINE_TOO_THIN', 'DETAIL_TOO_SMALL'])
    assert.ok(issues.some((i) => i.code === code));
  assert.ok(issues.every((i) => i.objectId === bad.objects[0]!.id && i.location.x === 30));
  await f.generation.decide(actor, job.id, 'accepted', 'Manual line-art fixture review');
  await assert.rejects(
    f.generation.decide(actor, job.id, 'rejected', 'Too late'),
    /ALREADY_REVIEWED/,
  );
  const quote = await f.ai.budget.quote(
    actor,
    f.project.id,
    'coloring.lineart-fake-1',
    'coloring.lineart',
    1,
  );
  const cancel = await f.generation.create(actor, f.project.id, { ...input, quoteId: quote.id });
  await new JobRecovery(f.ai.jobs).cancel(actor, cancel.id);
  assert.equal((await f.ai.budget.view(actor, f.project.id)).account.reserved_micros, '0');
  await mkdir('artifacts/stage105', { recursive: true });
  await writeFile(
    'artifacts/stage105/preflight.json',
    JSON.stringify({ correct: result.issues, invalid: issues }, null, 2),
  );
  await writeFile('artifacts/stage105/valid.json', JSON.stringify(row.document, null, 2) + '\n');
  await writeFile('artifacts/stage105/invalid.json', JSON.stringify(bad, null, 2) + '\n');
}
