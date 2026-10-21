import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { Works, type Actor, type IdentityService } from '../../packages/application/dist/index.js';
import type { Pool } from '../../packages/persistence/src/index.js';
import { jobFixture } from '../recovery/jobs/leases.js';
export async function verifyImportReview(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  base: string,
  cookie: string,
) {
  const f = await jobFixture(pool, identity, actor),
    browser = await chromium.launch({
      ...(process.env.CI ? {} : { channel: 'chrome' }),
      headless: true,
    }),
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
    await page.goto(base + '/?project=' + f.projectId);
    const section = page.getByRole('region', { name: 'Импорт сценария', exact: true });
    await section.getByLabel('Формат импорта').selectOption('pdf');
    await section
      .getByLabel('Файл сценария')
      .setInputFiles('tests/fixtures/import/pdf/profile.pdf');
    await section.getByRole('button', { name: 'Разобрать для проверки' }).click();
    const tree = section.getByRole('region', { name: 'Типизированное дерево' });
    await expect(tree.getByRole('article')).toHaveCount(10, { timeout: 20000 });
    const commit = section.getByRole('button', {
      name: 'Создать редакцию из импорта',
      exact: true,
    });
    await expect(commit).toBeDisabled();
    const rows = tree.getByRole('article'),
      row = rows.nth(3),
      nodeId = (await row.getAttribute('aria-label'))!.slice(5);
    await expect(row.getByLabel('Текст блока')).toHaveValue('Hello there.');
    await row.getByRole('button', { name: 'Показать источник', exact: true }).click();
    const source = section.getByRole('region', { name: 'Исходная страница', exact: true });
    await expect(source.getByAltText('Исходная страница 1')).toBeVisible({ timeout: 20000 });
    await expect(source.getByLabel('Исходный текст')).toHaveText('Hello there.');
    await row.getByLabel('Тип блока').selectOption('dialogue');
    await row.getByLabel('Текст блока').fill('Исправленная реплика.');
    await row.getByRole('button', { name: 'Ниже', exact: true }).click();
    await section.getByLabel('Только сомнительные блоки').check();
    await expect(tree.getByRole('article')).toHaveCount(8);
    await section.getByLabel('Только сомнительные блоки').uncheck();
    for (const check of await section
      .getByRole('region', { name: 'Обязательная проверка', exact: true })
      .getByRole('checkbox')
      .all())
      await check.check();
    await expect(commit).toBeDisabled();
    await section.getByRole('button', { name: 'Сохранить исправления' }).click();
    await expect(section.getByText('Исправления сохранены.', { exact: true })).toBeVisible();
    await section.getByLabel('Подтверждаю создание новой редакции').check();
    const responsePromise = page.waitForResponse(
      (r) => r.url().endsWith('/commit') && r.request().method() === 'POST',
    );
    await commit.click();
    const response = await responsePromise;
    assert.equal(response.status(), 200);
    const result = (await response.json()) as {
      workId: string;
      branchId: string;
      revisionId: string;
    };
    const works = new Works(pool, identity),
      scope = {
        organizationId: actor.organizationId,
        projectId: f.projectId,
        workId: result.workId,
        branchId: result.branchId,
      };
    const revision = await works.revision(actor, scope, result.revisionId),
      changed = revision.nodes.find((n) => n.id === nodeId)!;
    assert.equal(changed.text, 'Исправленная реплика.');
    assert.equal(changed.data.type, 'dialogue');
    assert.equal(changed.position, 4);
    await page.reload();
    await section.getByRole('button', { name: 'Открыть импорт', exact: true }).click();
    await expect(section.getByLabel('Текст блока').filter({ visible: true }).nth(4)).toHaveValue(
      'Исправленная реплика.',
    );
    await expect(commit).toBeDisabled();
    // Reopen the materialized document through the existing editor as well as the review record.
    await page.reload();
    await page
      .getByRole('region', { name: 'Совместный сценарий' })
      .getByRole('button', { name: 'profile.pdf', exact: true })
      .click();
    await expect(page.getByLabel('Текст ' + nodeId, { exact: true })).toHaveValue(
      'Исправленная реплика.',
    );
    // Structured import uses the same review screen and preserves nested dialogue groups.
    await section.getByLabel('Формат импорта').selectOption('fountain');
    await section
      .getByLabel('Файл сценария')
      .setInputFiles('tests/fixtures/import/fountain/profile.fountain');
    await section.getByRole('button', { name: 'Разобрать для проверки' }).click();
    await expect
      .poll(() =>
        section
          .getByLabel('Тип блока')
          .evaluateAll((elements) => elements.map((e) => (e as HTMLSelectElement).value)),
      )
      .toContain('dual_dialogue');
    await expect(commit).toBeDisabled();
    await section.getByRole('button', { name: 'Сохранить исправления' }).click();
    await expect(section.getByText('Исправления сохранены.', { exact: true })).toBeVisible();
    await section.getByLabel('Подтверждаю создание новой редакции').check();
    const structuredPromise = page.waitForResponse(
      (r) => r.url().endsWith('/commit') && r.request().method() === 'POST',
    );
    await commit.click();
    const structuredResponse = await structuredPromise;
    assert.equal(structuredResponse.status(), 200);
    const structured = (await structuredResponse.json()) as typeof result;
    const nested = await works.revision(
      actor,
      { ...scope, workId: structured.workId, branchId: structured.branchId },
      structured.revisionId,
    );
    const dual = nested.nodes.find((n) => n.data.type === 'dual_dialogue')!;
    assert.ok(dual);
    assert.equal(
      nested.nodes.filter((n) => n.parentId === dual.id && n.data.type === 'dialogue_group').length,
      2,
    );
    assert.equal((await works.revision(actor, scope, result.revisionId)).hash, revision.hash);
    // Literal paste is rendered as text, including text that looks like executable HTML.
    await section.getByLabel('Формат импорта').selectOption('paste');
    const literal = '<script>window.importExecuted=true</script>';
    await section.getByLabel('Текст для вставки').fill(literal);
    await section.getByRole('button', { name: 'Разобрать для проверки' }).click();
    await expect(section.getByLabel('Текст блока')).toHaveCount(1);
    await expect(section.getByLabel('Текст блока')).toHaveValue(literal);
    assert.equal(await page.evaluate(() => Reflect.get(window, 'importExecuted')), undefined);
  } finally {
    await context.close();
    await browser.close();
  }
}
