import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import {
  ScreenplayExports,
  Works,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { SnapshotNode } from '../../../packages/domain/dist/index.js';
import {
  exportDocument,
  canonicalExport,
  exportText,
  rtfEscape,
} from '../../../packages/rendering/dist/screenplay/export-index.js';
import { DockerImportParser, Production } from '../../../packages/application/dist/index.js';
import { ChromeExportRenderer } from '../../../apps/worker/src/adapters/chrome-export.js';
import { screenplayCsv } from '../../../packages/rendering/dist/screenplay/export-index.js';
import { productionBaseline } from '../../../packages/rendering/dist/screenplay/index.js';
export async function verifyExports(pool: Pool, identity: IdentityService, actor: Actor) {
  const works = new Works(pool, identity),
    exports = new ScreenplayExports(works, new ChromeExportRenderer());
  const project = await works.projects.create(actor, {
    name: 'Export corpus',
    approverUserId: actor.userId,
    rightsHolder: { kind: 'person', name: 'Synthetic' },
  });
  await works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.write','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, project.id],
    ),
  );
  const scope = await works.projects.run(actor, (c) =>
    works.repository.create(c, actor.organizationId, project.id, 'Export corpus'),
  );
  const root = randomUUID();
  const nodes: SnapshotNode[] = [{ id: root, parentId: null, kind: 'root', position: 0, data: {} }];
  for (const [i, [type, text]] of (
    [
      ['scene_heading', 'INT. LIGHTHOUSE - DAY'],
      ['character', 'KEEPER'],
      ['dialogue', 'A long dialogue with a careful line break. '.repeat(150)],
      ['scene_heading', 'EXT. BAY - NIGHT'],
      ['action', 'Привет, мир. العربية: مرحبا بالعالم'],
      ['hidden_note', 'SECRET HIDDEN'],
      ['note', 'VISIBLE NOTE'],
    ] as const
  ).entries())
    nodes.push({
      id: randomUUID(),
      parentId: root,
      kind: 'scene',
      position: i,
      data: { type, sceneNumber: i === 0 ? '2A' : '2B' },
      text,
    });
  const revision = await works.projects.run(actor, (c) =>
    works.repository.snapshot(c, scope, null, nodes),
  );
  for (const [to, expectedVersion] of [
    ['editing', 1],
    ['approved', 2],
  ] as const)
    await works.lifecycle(actor, scope, {
      to,
      expectedVersion,
      revisionId: revision.id,
      hash: revision.hash,
      reason: 'Synthetic export approval',
    });
  await assert.rejects(
    exports.create(actor, scope, revision.id, 'docx', {
      version: 1,
      title: 'Denied',
      author: '',
      mode: 'clean',
      notes: 'exclude',
    }),
    /ACCESS_DENIED/,
  );
  await works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.export','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, project.id],
    ),
  );
  const job = await exports.create(actor, scope, revision.id, 'docx', {
    version: 1,
    title: 'VEGA export corpus',
    author: 'Synthetic author',
    mode: 'production',
    notes: 'exclude',
  });
  const claimed = await exports.jobs.claim(actor, randomUUID());
  assert.equal(claimed?.id, job.id);
  await exports.execute(actor, {
    id: job.id,
    workerId: claimed!.lease_owner!,
    token: claimed!.fencing_token,
  });
  const result = await exports.get(actor, job.id);
  assert.equal(result.state, 'completed');
  const bytes = Buffer.from(result.bytes!, 'base64');
  assert.equal(createHash('sha256').update(bytes).digest('hex'), result.artifactHash);
  assert.equal(
    (await works.projects.run(actor, (c) => works.read(c, scope, revision.id))).hash,
    revision.hash,
  );
  await mkdir('artifacts/stage-71', { recursive: true });
  await writeFile('artifacts/stage-71/sample.docx', bytes);
  await writeFile(
    'artifacts/stage-71/result.json',
    JSON.stringify({ ...result, bytes: undefined }, null, 2),
  );
  const profile = {
    version: 1 as const,
    title: 'Unicode {test} \\ 😀',
    author: 'Author',
    mode: 'clean' as const,
    notes: 'exclude' as const,
  };
  const document = exportDocument(nodes, profile);
  assert.deepEqual(JSON.parse(canonicalExport(document)), document);
  assert.ok(!exportText(document).includes('SECRET HIDDEN'));
  assert.ok(!exportText(document).includes('VISIBLE NOTE'));
  assert.ok(
    !canonicalExport(
      exportDocument(nodes, {
        ...profile,
        mode: 'production',
        baseline: productionBaseline(nodes),
      }),
    ).includes('SECRET HIDDEN'),
  );
  assert.equal(rtfEscape('😀'), '\\u-10179?\\u-8704?');
  for (const format of ['rtf', 'txt', 'json', 'csv', 'pdf']) {
    const pdfProfile = {
      ...profile,
      title: 'VEGA PDF corpus',
      mode: 'production' as const,
      baseline: productionBaseline(nodes.map((n) => (n.text ? { ...n, text: 'previous' } : n))),
    };
    const task = await exports.create(
      actor,
      scope,
      revision.id,
      format,
      format === 'pdf' ? pdfProfile : profile,
    );
    const claimed = await exports.jobs.claim(actor, randomUUID());
    assert.equal(claimed!.id, task.id);
    await exports.execute(actor, {
      id: task.id,
      workerId: claimed!.lease_owner!,
      token: claimed!.fencing_token,
    });
    const artifact = Buffer.from((await exports.get(actor, task.id)).bytes!, 'base64');
    if (format === 'pdf') {
      assert.equal(artifact.subarray(0, 4).toString(), '%PDF');
      await mkdir('artifacts/stage-73', { recursive: true });
      await writeFile('artifacts/stage-73/sample.pdf', artifact);
      await writeFile(
        'artifacts/stage-73/metadata.json',
        JSON.stringify({ ...(await exports.get(actor, task.id)), bytes: undefined }, null, 2),
      );
    }
    if (format === 'csv') {
      const csv = artifact.toString('utf8');
      assert.ok(csv.includes('"2A"'));
      assert.ok(csv.includes('"2B"'));
      const malicious = structuredClone(document);
      malicious.nodes.find((n) => n.text)!.text = ' =HYPERLINK("evil")\ncomma,quote"';
      assert.ok(screenplayCsv(malicious).includes('"\' =HYPERLINK(""evil"")\ncomma,quote"""'));
      await mkdir('artifacts/stage-73', { recursive: true });
      await writeFile('artifacts/stage-73/report.csv', artifact);
      await writeFile('artifacts/stage-73/expected.json', JSON.stringify(document.nodes));
    }
    if (format === 'json') assert.deepEqual(JSON.parse(artifact.toString()), document);
    if (format === 'txt') assert.equal(artifact.toString(), exportText(document));
    if (format === 'rtf') {
      const parsed = await new DockerImportParser().parse('rtf', artifact, 'utf-8');
      // striprtf exposes surrogate pairs as separate Python characters; compare UTF-16 text.
      assert.equal(parsed.sourceText.trim(), exportText(document).trim());
    }
  }
  const production = await new Production(works).create(actor, scope, {
    revisionId: revision.id,
    label: 'Blue revision',
    date: '2026-10-21',
    color: 'blue',
  });
  const productionJob = await exports.create(actor, scope, revision.id, 'docx', {
    ...profile,
    title: 'VEGA production export',
    mode: 'production',
    productionSetId: production.id,
  });
  const productionLease = await exports.jobs.claim(actor, randomUUID());
  await exports.execute(actor, {
    id: productionJob.id,
    workerId: productionLease!.lease_owner!,
    token: productionLease!.fencing_token,
  });
  const productionBytes = Buffer.from(
    (await exports.get(actor, productionJob.id)).bytes!,
    'base64',
  );
  assert.ok(
    (await new DockerImportParser().parse('docx', productionBytes, 'utf-8')).sourceText.includes(
      'Blue revision / 2026-10-21 / blue',
    ),
  );
  await writeFile('artifacts/stage-71/production.docx', productionBytes);
  const approved = (
    await works.projects.run(actor, (c) =>
      c.query('SELECT state,approved_revision_id,approved_hash FROM works WHERE id=$1', [
        scope.workId,
      ]),
    )
  ).rows[0];
  assert.equal(approved.state, 'approved');
  assert.equal(approved.approved_revision_id, revision.id);
  assert.equal(approved.approved_hash, revision.hash);
  await works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,work_id,created_by) VALUES($1,$2,'user',$3,'works.read','deny',$4,$5,$3)",
      [randomUUID(), actor.organizationId, actor.userId, project.id, scope.workId],
    ),
  );
  await assert.rejects(exports.jobs.get(actor, job.id), /ACCESS_DENIED/);
  await assert.rejects(exports.get(actor, job.id), /ACCESS_DENIED/);
  assert.equal((await exports.jobs.list(actor, project.id)).items.length, 0);
}
