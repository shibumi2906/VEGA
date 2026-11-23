import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import {
  Education,
  Assets,
  Rights,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { educationTemplate, type TeacherKey } from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { aiFixture } from '../ai/fixture.js';
export async function educationFixture(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await aiFixture(pool, identity, actor);
  return { ...f, education: new Education(new Rights(new Assets(f.works.projects, storage))) };
}
export async function verifyEducation(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
  base: string,
  cookie: string,
) {
  const f = await educationFixture(pool, identity, actor, storage),
    d = educationTemplate(randomUUID),
    first = await f.education.save(actor, f.project.id, { document: d, expectedVersion: 0 });
  const key: TeacherKey = {
    schemaVersion: 1,
    learnerRevisionId: first.id,
    learnerHash: first.hash,
    answers: [
      {
        taskId: d.tasks[0]!.id,
        answer: 'SECRET_TEACHER_482',
        explanation: 'Teacher only explanation',
        rubricId: d.tasks[0]!.rubric[0]!.id,
        points: 2,
      },
    ],
  };
  const teacher = await f.education.saveKey(actor, f.project.id, key);
  const learner = await f.education.get(actor, f.project.id, first.id);
  assert.doesNotMatch(JSON.stringify(learner), /SECRET_TEACHER|answers|explanation/);
  assert.equal(
    (await f.education.getKey(actor, f.project.id, teacher.id)).document.answers[0]!.answer,
    'SECRET_TEACHER_482',
  );
  const changed = structuredClone(d);
  changed.tasks[0]!.prompt = 'Describe two original details.';
  const second = await f.education.save(actor, f.project.id, {
    document: changed,
    documentId: first.documentId,
    expectedVersion: 1,
  });
  assert.equal(second.version, 2);
  assert.equal(
    (await f.education.get(actor, f.project.id, first.id)).document.tasks[0]!.prompt,
    d.tasks[0]!.prompt,
  );
  await assert.rejects(
    f.education.save(actor, f.project.id, {
      document: { ...d, answerKey: 'hidden' } as unknown as typeof d,
      expectedVersion: 0,
    }),
    /DOCUMENT_INVALID/,
  );
  const missing = structuredClone(d);
  missing.tasks[0]!.goal = '';
  await assert.rejects(
    f.education.save(actor, f.project.id, { document: missing, expectedVersion: 0 }),
    /DOCUMENT_INVALID/,
  );
  await f.education.approve(actor, f.project.id, first.id, first.hash);
  assert.equal((await f.education.get(actor, f.project.id, first.id)).approved, true);
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.export','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id],
    ),
  );
  assert.doesNotMatch(
    Buffer.from(
      (await f.education.artifact(actor, f.project.id, first.id, 'learner')).bytes,
      'base64',
    ).toString(),
    /SECRET_TEACHER/,
  );
  assert.match(
    Buffer.from(
      (await f.education.artifact(actor, f.project.id, teacher.id, 'teacher')).bytes,
      'base64',
    ).toString(),
    /SECRET_TEACHER/,
  );
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    await context.addCookies([
      {
        name: '__Host-vega_session',
        value: cookie.split('=')[1]!,
        url: base,
        secure: true,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    const page = await context.newPage();
    await page.goto(base + '/?project=' + f.project.id + '&section=education');
    const section = page.getByRole('region', { name: 'Учебный редактор', exact: true });
    await section.getByLabel('Версия учебного документа', { exact: true }).selectOption(second.id);
    await section
      .getByLabel('Task 0 prompt', { exact: true })
      .fill('Name two details in your own words.');
    await section.getByRole('button', { name: 'Сохранить учебный документ', exact: true }).click();
    await expect(section.getByRole('status')).toContainText('v3');
    await section.getByLabel('ID ключа преподавателя', { exact: true }).fill(teacher.id);
    const [keyResponse] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/education/keys/' + teacher.id)),
      section.getByRole('button', { name: 'Открыть teacher key', exact: true }).click(),
    ]);
    assert.equal(keyResponse.status(), 200);
    assert.equal((await keyResponse.json()).document.answers[0].answer, 'SECRET_TEACHER_482');

    await expect(section.getByLabel('Ключ преподавателя JSON', { exact: true })).toHaveValue(
      /SECRET_TEACHER_482/,
    );
    await section.getByRole('button', { name: 'Проверить learner и key', exact: true }).click();
    await expect(section.getByLabel('Проблемы учебного материала', { exact: true })).toContainText(
      'KEY_REVISION_MISMATCH',
    );
    await mkdir('artifacts/stage109', { recursive: true });
    await section.screenshot({ path: 'artifacts/stage109/editor.png' });
    await writeFile('artifacts/stage109/learner.json', JSON.stringify(learner.document, null, 2));
    await f.works.projects.run(actor, (c) =>
      c.query(
        "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.approve','deny',$4,$3)",
        [randomUUID(), actor.organizationId, actor.userId, f.project.id],
      ),
    );
    await assert.rejects(f.education.getKey(actor, f.project.id, teacher.id), /ACCESS_DENIED/);
    await assert.rejects(
      f.education.artifact(actor, f.project.id, teacher.id, 'teacher'),
      /ACCESS_DENIED/,
    );
    assert.equal((await f.education.get(actor, f.project.id, first.id)).canTeacher, false);
    const response = await context.request.get(
      base + '/v1/projects/' + f.project.id + '/education/keys/' + teacher.id + '/artifact',
    );
    assert.equal(response.status(), 403);
  } finally {
    await browser.close();
  }
}
