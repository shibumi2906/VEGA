import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import {
  DirectorExports,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { directorTiming } from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { ChromeDirectorRenderer } from '../../../apps/worker/src/adapters/director-export.js';
import { directorFixture } from '../../integration/director/model.js';
export async function verifyDirectorExports(pool: Pool, identity: IdentityService, actor: Actor) {
  const f = await directorFixture(pool, identity, actor),
    template = f.document.scenes[0]!.shots[0]!;
  f.document.scenes[0]!.shots = Array.from({ length: 16 }, (_, i) => ({
    ...structuredClone(template),
    id: randomUUID(),
    number: '2A-' + (i + 1),
    startMs: i * 5000,
    action: `Кадр ${i + 1}. The keeper follows the signal through the laboratory. Камера и звук сохраняются.`,
    comments: 'Control ' + (i + 1),
    sound: template.sound.map((s) => ({ ...s, id: randomUUID(), text: 'Signal / Сигнал / إشارة' })),
  }));
  const saved = await f.director.save(actor, f.scope, f.document, 0);
  await f.director.approve(actor, f.scope, saved.id, 1);
  const exports = new DirectorExports(f.director, new ChromeDirectorRenderer());
  await assert.rejects(exports.create(actor, f.scope, saved.id, 'json'), /ACCESS_DENIED/);
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.export','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id],
    ),
  );
  await mkdir('artifacts/stage87', { recursive: true });
  const hashes: Record<string, unknown> = {};
  for (const format of ['json', 'csv', 'docx', 'pdf']) {
    const task = await exports.create(actor, f.scope, saved.id, format),
      job = await exports.jobs.claim(actor, randomUUID());
    assert.equal(job!.id, task.id);
    await exports.execute(actor, {
      id: job!.id,
      workerId: job!.lease_owner!,
      token: job!.fencing_token,
    });
    const result = await exports.get(actor, task.id),
      bytes = Buffer.from(result.bytes!, 'base64');
    assert.equal(result.revisionId, saved.id);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), result.artifactHash);
    if (format === 'json') {
      const payload = JSON.parse(bytes.toString());
      assert.deepEqual(payload.document, saved.document);
      assert.equal(payload.timing.computedMs, 80000);
    }
    if (format === 'pdf') assert.equal(bytes.subarray(0, 4).toString(), '%PDF');
    await writeFile('artifacts/stage87/director.' + format, bytes);
    hashes[format] = { hash: result.artifactHash, toolchain: result.toolchain };
  }
  assert.equal((await f.director.get(actor, f.scope, saved.id)).document.targetMs, 10000);
  assert.equal(directorTiming(saved.document).computedMs, 80000);
  await writeFile(
    'artifacts/stage87/checks.json',
    JSON.stringify({ hashes, revisionId: saved.id, computedMs: 80000, targetMs: 10000 }, null, 2),
  );
}
