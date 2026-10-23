import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import {
  Narratives,
  NarrativeExports,
  Assets,
  Rights,
  VisualBibles,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { narrativeTemplate, verifyNarrativePackage } from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { ChromeStudioRenderer } from '../../../apps/worker/src/adapters/studio-export.js';
import { aiFixture } from '../ai/fixture.js';
export async function verifyNarrativeExports(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await aiFixture(pool, identity, actor),
    narratives = new Narratives(f.works.projects),
    exports = new NarrativeExports(
      narratives,
      new VisualBibles(new Rights(new Assets(f.works.projects, storage))),
      new ChromeStudioRenderer(),
    ),
    d = narrativeTemplate(randomUUID),
    row = await narratives.save(actor, f.project.id, { document: d, expectedVersion: 0 }),
    expectations = [
      {
        label: 'Original golden path',
        edges: [d.edges[0]!.id],
        ending: d.nodes[1]!.id,
        state: { visited: true },
      },
    ];
  await assert.rejects(
    exports.create(actor, f.project.id, row.id, 'json', expectations),
    /ACCESS_DENIED/,
  );
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.export','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id],
    ),
  );
  await assert.rejects(
    exports.create(actor, f.project.id, row.id, 'json', expectations),
    /APPROVAL_REQUIRED/,
  );
  await narratives.approve(actor, f.project.id, row.id, row.hash);
  await mkdir('artifacts/stage121', { recursive: true });
  let last = '';
  for (const format of ['json', 'html', 'pdf']) {
    const job = await exports.create(actor, f.project.id, row.id, format, expectations),
      claim = await exports.artifacts.jobs.claim(actor, randomUUID());
    assert.equal(claim!.id, job.id);
    await exports.artifacts.execute(actor, {
      id: job.id,
      workerId: claim!.lease_owner!,
      token: claim!.fencing_token,
    });
    const result = await exports.artifacts.get(actor, job.id),
      bytes = Buffer.from(result.bytes!, 'base64');
    if (format === 'json')
      assert.equal(
        verifyNarrativePackage(JSON.parse(bytes.toString())).paths[0]!.state.visited,
        true,
      );
    if (format === 'html') assert.match(bytes.toString(), /Golden paths/);
    if (format === 'pdf') assert.equal(bytes.subarray(0, 4).toString(), '%PDF');
    await writeFile('artifacts/stage121/narrative.' + format, bytes);
    last = job.id;
  }
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.export','deny',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id],
    ),
  );
  await assert.rejects(exports.artifacts.get(actor, last), /ACCESS_DENIED/);
}
