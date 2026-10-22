import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { educationFixture } from './education.js';
import { originalImage } from './original-image.js';
import {
  EducationExports,
  type IdentityService,
  type Actor,
} from '../../../packages/application/dist/index.js';
import { educationTemplate, type TeacherKey } from '../../../packages/domain/dist/index.js';
import { ChromeStudioRenderer } from '../../../apps/worker/src/adapters/studio-export.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
export async function verifyEducationExports(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await educationFixture(pool, identity, actor, storage),
    d = educationTemplate(randomUUID);
  const image = await originalImage(f.education.rights, actor, f.project.id);
  d.tasks[0]!.illustrations = [
    {
      assetVersionId: image.versionId,
      alt: 'Original geometric scene',
      caption: 'Original illustration',
    },
  ];
  const row = await f.education.save(actor, f.project.id, { document: d, expectedVersion: 0 });
  const key: TeacherKey = {
    schemaVersion: 1,
    learnerRevisionId: row.id,
    learnerHash: row.hash,
    answers: [
      {
        taskId: d.tasks[0]!.id,
        answer: 'SECRET_TEACHER_111',
        explanation: 'Private explanation',
        rubricId: d.tasks[0]!.rubric[0]!.id,
        points: 2,
      },
    ],
  };
  const teacher = await f.education.saveKey(actor, f.project.id, key);
  const exports = new EducationExports(f.education, new ChromeStudioRenderer());
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.export','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id],
    ),
  );
  await assert.rejects(
    exports.create(actor, f.project.id, row.id, 'learner', 'pdf'),
    /APPROVAL_REQUIRED/,
  );
  await f.education.approve(actor, f.project.id, row.id, row.hash);
  await mkdir('artifacts/stage111', { recursive: true });
  const teacherJobs: string[] = [];
  for (const audience of ['learner', 'teacher'] as const)
    for (const format of ['json', 'docx', 'pdf']) {
      const job = await exports.create(
        actor,
        f.project.id,
        audience === 'learner' ? row.id : teacher.id,
        audience,
        format,
      );
      const claim = await exports.artifacts.jobs.claim(actor, randomUUID());
      assert.equal(claim!.id, job.id);
      await exports.artifacts.execute(actor, {
        id: job.id,
        workerId: claim!.lease_owner!,
        token: claim!.fencing_token,
      });
      const result = await exports.artifacts.get(actor, job.id),
        bytes = Buffer.from(result.bytes!, 'base64');
      if (audience === 'learner')
        assert.doesNotMatch(JSON.stringify(result.toolchain), /SECRET|answers|explanation/);
      if (format === 'json')
        assert.equal(bytes.toString().includes('SECRET_TEACHER_111'), audience === 'teacher');
      if (format === 'docx') assert.equal(bytes.subarray(0, 2).toString(), 'PK');
      if (format === 'pdf') assert.equal(bytes.subarray(0, 4).toString(), '%PDF');
      await writeFile(`artifacts/stage111/${audience}.${format}`, bytes);
      await writeFile(
        `artifacts/stage111/${audience}-${format}.manifest.json`,
        JSON.stringify(result.toolchain, null, 2),
      );
      if (audience === 'teacher') teacherJobs.push(job.id);
    }
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.approve','deny',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id],
    ),
  );
  for (const id of teacherJobs) {
    await assert.rejects(exports.artifacts.get(actor, id), /ACCESS_DENIED/);
    await assert.rejects(exports.artifacts.jobs.get(actor, id), /ACCESS_DENIED/);
  }
  assert.ok(
    (await exports.artifacts.jobs.list(actor, f.project.id)).items.every(
      (j) => !teacherJobs.includes(j.id),
    ),
  );
}
