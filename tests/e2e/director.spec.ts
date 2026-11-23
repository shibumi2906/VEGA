import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import type { Actor, IdentityService } from '../../packages/application/dist/index.js';
import type { Pool } from '../../packages/persistence/src/index.js';
import { directorFixture } from '../integration/director/model.js';
export async function verifyDirectorUI(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  base: string,
  cookie: string,
) {
  const f = await directorFixture(pool, identity, actor),
    second = structuredClone(f.document.scenes[0]!.shots[0]!);
  second.id = randomUUID();
  second.number = '2A-2';
  second.startMs = 5000;
  second.sound.forEach((s) => (s.id = randomUUID()));
  f.document.scenes[0]!.shots.push(second);
  await f.director.save(actor, f.scope, f.document, 0);
  const candidateScope = { ...f.scope, branchId: randomUUID() };
  const candidateSource = await f.works.projects.run(actor, async (c) => {
    await c.query(
      'INSERT INTO work_branches(id,organization_id,project_id,work_id,name) VALUES($1,$2,$3,$4,$5)',
      [candidateScope.branchId, actor.organizationId, f.project.id, f.scope.workId, 'batch-review'],
    );
    return f.works.repository.snapshot(c, candidateScope, null, f.nodes, [f.source.id]);
  });
  const candidateDocument = structuredClone(f.document);
  candidateDocument.source = {
    ...candidateScope,
    revisionId: candidateSource.id,
    hash: candidateSource.hash,
  };
  candidateDocument.title = 'Ветка-кандидат';
  await f.director.save(actor, candidateScope, candidateDocument, 0);
  const browser = await chromium.launch({ channel: 'chrome', headless: true }),
    context = await browser.newContext({ ignoreHTTPSErrors: true });
  try {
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
    await page.goto(base + '/?project=' + f.project.id + '&section=director');
    const section = page.getByRole('region', { name: 'Режиссёрская таблица', exact: true });
    await section.getByLabel('Исходный сценарий').selectOption(f.scope.branchId);
    await expect(section.getByLabel('Локация', { exact: true }).first()).toHaveValue('Лаборатория');
    await section.getByLabel('Локация', { exact: true }).first().fill('Павильон 4');
    await section.getByLabel('Номер кадра').first().fill('2A-1B');
    await section.getByLabel('Камера movement').first().fill('dolly');
    await section.getByLabel('Комментарий', { exact: true }).first().fill('Контрольная сцена');
    await section.getByLabel('Текст звука', { exact: true }).first().fill('Изменённый сигнал');
    await section.getByLabel('Номер кадра').first().focus();
    await page.keyboard.press('Alt+ArrowRight');
    await expect(section.getByLabel('Локация', { exact: true }).first()).toBeFocused();
    await section.getByRole('button', { name: 'Ниже', exact: true }).first().click();
    await section
      .getByRole('button', { name: 'Сохранить режиссёрскую редакцию', exact: true })
      .click();
    await expect(section.getByRole('status')).toHaveText('Режиссёрская редакция сохранена');
    await page.reload();
    await section.getByLabel('Исходный сценарий').selectOption(f.scope.branchId);
    await expect(section.getByLabel('Номер кадра').nth(1)).toHaveValue('2A-1B');
    await expect(section.getByLabel('Локация', { exact: true }).nth(1)).toHaveValue('Павильон 4');
    await expect(section.getByLabel('Камера movement').nth(1)).toHaveValue('dolly');
    const saved = await f.director.get(actor, f.scope);
    assert.equal(saved.document.scenes[0]!.number, '2A');
    assert.equal(saved.document.scenes[0]!.shots[1]!.sound[0]!.text, 'Изменённый сигнал');
    assert.equal(saved.document.scenes[0]!.shots[1]!.comments, 'Контрольная сцена');
    await mkdir('artifacts/stage85', { recursive: true });
    await section.screenshot({ path: 'artifacts/stage85/director-table.png' });
    await section.getByLabel('Исходный сценарий').selectOption(candidateScope.branchId);
    await expect(section.getByLabel('Название документа')).toHaveValue('Ветка-кандидат');
    await section.getByLabel('Локация', { exact: true }).first().fill('Только кандидат');
    await section
      .getByRole('button', { name: 'Сохранить режиссёрскую редакцию', exact: true })
      .click();
    await expect(section.getByRole('status')).toHaveText('Режиссёрская редакция сохранена');
    await section.getByLabel('Исходный сценарий').selectOption(f.scope.branchId);
    await expect(section.getByLabel('Локация', { exact: true }).nth(1)).toHaveValue('Павильон 4');
    assert.equal((await f.director.get(actor, f.scope)).canonical_hash, saved.canonical_hash);
    await f.works.projects.run(actor, (c) =>
      c.query(
        "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,work_id,created_by) VALUES($1,$2,'user',$3,'works.write','deny',$4,$5,$3)",
        [randomUUID(), actor.organizationId, actor.userId, f.project.id, f.scope.workId],
      ),
    );
    await page.reload();
    await section.getByLabel('Исходный сценарий').selectOption(f.scope.branchId);
    await expect(
      section.getByRole('button', { name: 'Сохранить режиссёрскую редакцию', exact: true }),
    ).toBeDisabled();
    await assert.rejects(
      f.director.save(actor, f.scope, saved.document, saved.version),
      /ACCESS_DENIED/,
    );
    const status = await page.evaluate(
      async ({ url, document, version }) => {
        const session = await (await fetch('/v1/identity/session')).json();
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-csrf-token': session.csrfToken,
            'if-match': `"v${version}"`,
          },
          body: JSON.stringify({ document, expectedVersion: version }),
        });
        return response.status;
      },
      {
        url: `/v1/projects/${f.project.id}/works/${f.scope.workId}/branches/${f.scope.branchId}/director`,
        document: saved.document,
        version: saved.version,
      },
    );
    assert.equal(status, 403);
  } finally {
    await context.close();
    await browser.close();
  }
}
