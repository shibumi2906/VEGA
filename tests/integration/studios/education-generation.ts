import { request } from '@playwright/test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import {
  AiService,
  EducationGeneration,
  validateEducationPackage,
  JobRecovery,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import {
  educationTemplate,
  type TeacherKey,
  type LearnerDocument,
} from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { educationFixture } from './education.js';
export async function verifyEducationGeneration(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
  base: string,
  cookie: string,
) {
  const f = await educationFixture(pool, identity, actor, storage),
    ai = new AiService(f.works),
    generation = new EducationGeneration(f.education, ai),
    d = educationTemplate(randomUUID),
    scope = await f.works.projects.run(actor, (c) =>
      f.works.repository.create(c, actor.organizationId, f.project.id, 'Educational source'),
    );
  const root = randomUUID(),
    scene = randomUUID(),
    revision = await f.works.save(actor, scope, null, [
      { id: root, parentId: null, kind: 'root', position: 0, data: {} },
      {
        id: scene,
        parentId: root,
        kind: 'scene',
        position: 0,
        data: {},
        text: 'A keeper hears a distant sound in a quiet room.',
      },
    ]);
  d.tasks[0]!.sources = [
    {
      kind: 'revision',
      projectId: f.project.id,
      workId: scope.workId,
      branchId: scope.branchId,
      revisionId: revision.id,
      nodeId: scene,
    },
  ];
  d.tasks.push({
    ...structuredClone(d.tasks[0]!),
    id: randomUUID(),
    rubric: d.tasks[0]!.rubric.map((r) => ({ ...r, id: randomUUID() })),
  });
  const seed = await f.education.save(actor, f.project.id, { document: d, expectedVersion: 0 });
  await ai.configure(actor, ['education.learner-fake-1', 'education.key-fake-1']);
  await ai.budget.configure(actor, f.project.id, '1000000', 'USD');
  async function execute(audience: 'learner' | 'teacher', learnerRevisionId: string) {
    const capability = audience === 'learner' ? 'education.learner' : 'education.key',
      quote = await ai.budget.quote(actor, f.project.id, capability + '-fake-1', capability, 1),
      job = await generation.create(actor, f.project.id, {
        learnerRevisionId,
        audience,
        quoteId: quote.id,
      }),
      claim = await ai.jobs.claim(actor, randomUUID());
    assert.equal(claim!.id, job.id);
    const result = await generation.execute(actor, {
      id: job.id,
      workerId: claim!.lease_owner!,
      token: claim!.fencing_token,
    });
    assert.equal(result.fake, true);
    assert.equal(result.costMicros, '0');
    return { job, result };
  }
  const student = await execute('learner', seed.id),
    row = await f.education.get(actor, f.project.id, student.result.resultId);
  assert.notEqual(row.id, seed.id);
  assert.equal((await f.education.get(actor, f.project.id, seed.id)).hash, seed.hash);
  await f.education.approve(actor, f.project.id, row.id, row.hash);
  const first = await execute('teacher', row.id),
    key = await f.education.getKey(actor, f.project.id, first.result.resultId),
    second = await execute('teacher', row.id);
  assert.notEqual(first.result.resultId, second.result.resultId);
  assert.equal((await f.education.get(actor, f.project.id, row.id)).hash, row.hash);
  assert.equal((await f.education.get(actor, f.project.id, row.id)).approved, true);
  assert.deepEqual(validateEducationPackage(row.document, key.document, row.id, row.hash), []);
  const secretKey: TeacherKey = {
    ...key.document,
    answers: key.document.answers.map((a) => ({ ...a, answer: 'SECRET_ANSWER_729' })),
  };
  const cases = [];
  for (const field of ['metadata', 'comments', 'alt']) {
    const leaked = structuredClone(row.document) as LearnerDocument & Record<string, unknown>;
    if (field === 'alt')
      leaked.tasks[0]!.illustrations = [
        { assetVersionId: randomUUID(), alt: 'SECRET_ANSWER_729', caption: '' },
      ];
    else leaked[field] = 'SECRET_ANSWER_729';
    const issues = validateEducationPackage(leaked, secretKey, row.id, row.hash);
    assert.ok(issues.some((i) => i.code === 'ANSWER_LEAK'));
    assert.doesNotMatch(JSON.stringify(issues), /SECRET_ANSWER/);
    cases.push({ field, issues });
  }
  const mismatched = structuredClone(key.document);
  mismatched.answers[0]!.rubricId = randomUUID();
  const mismatch = validateEducationPackage(row.document, mismatched, row.id, row.hash);
  assert.ok(mismatch.some((i) => i.code === 'KEY_RUBRIC_MISMATCH'));
  assert.ok(mismatch.some((i) => i.code === 'KEY_COVERAGE_MISSING'));
  await assert.rejects(f.education.saveKey(actor, f.project.id, mismatched), /KEY_INCONSISTENT/);
  assert.ok(
    validateEducationPackage({} as LearnerDocument, key.document, row.id, row.hash).some(
      (i) => i.code === 'LEARNER_SCHEMA_INVALID',
    ),
  );
  const quote = await ai.budget.quote(
      actor,
      f.project.id,
      'education.key-fake-1',
      'education.key',
      1,
    ),
    cancel = await generation.create(actor, f.project.id, {
      audience: 'teacher',
      learnerRevisionId: row.id,
      quoteId: quote.id,
    });
  await new JobRecovery(ai.jobs).cancel(actor, cancel.id);
  assert.equal((await ai.budget.view(actor, f.project.id)).account.reserved_micros, '0');
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.approve','deny',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id],
    ),
  );
  await assert.rejects(generation.get(actor, first.job.id), /ACCESS_DENIED/);
  await assert.rejects(ai.jobs.get(actor, first.job.id), /ACCESS_DENIED/);
  const jobs = await ai.jobs.list(actor, f.project.id);
  assert.ok(jobs.items.every((j) => j.kind !== 'education.key.generate'));
  assert.equal((await generation.get(actor, student.job.id)).audience, 'learner');
  const client = await request.newContext({
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { Cookie: cookie },
  });
  try {
    assert.equal(
      (
        await client.get(
          base + '/v1/projects/' + f.project.id + '/education/generation/' + first.job.id,
        )
      ).status(),
      403,
    );
    assert.equal((await client.get(base + '/v1/jobs/' + first.job.id)).status(), 403);
  } finally {
    await client.dispose();
  }
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,work_id,created_by) VALUES($1,$2,'user',$3,'works.read','deny',$4,$5,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id, scope.workId],
    ),
  );
  await assert.rejects(generation.get(actor, student.job.id), /ACCESS_DENIED/);
  await mkdir('artifacts/stage110', { recursive: true });
  await writeFile(
    'artifacts/stage110/validation.json',
    JSON.stringify({ cases, mismatch, studentHash: row.hash }, null, 2),
  );
  await writeFile('artifacts/stage110/learner.json', JSON.stringify(row.document, null, 2));
  assert.doesNotMatch(JSON.stringify(row.document), /answers|explanation|SECRET/);
}
