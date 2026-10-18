import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
  Projects,
  type Actor,
  type IdentityService,
} from '../../packages/application/dist/index.js';
import type { Pool } from '../../packages/persistence/src/index.js';
export async function verifyAssetLibrary(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  base: string,
  cookie: string,
  otherCookie: string,
) {
  const projects = new Projects(pool, identity);
  const project = await projects.create(actor, {
    name: 'Library E2E',
    approverUserId: actor.userId,
    rightsHolder: { kind: 'person', name: 'Own author' },
  });
  await projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.write','allow',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, project.id],
    ),
  );
  const browser = await chromium.launch({
    ...(process.env.CI ? {} : { channel: 'chrome' }),
    headless: true,
  });
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const setCookie = async (value: string) =>
    context.addCookies([
      {
        name: '__Host-vega_session',
        value: value.split('=')[1]!,
        url: base,
        secure: true,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
  try {
    await setCookie(cookie);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(base + '/?project=' + project.id);
    const library = page.getByRole('region', { name: 'Библиотека файлов' });
    await expect(library).toBeVisible();
    await library.getByLabel('Собственный файл').setInputFiles({
      name: 'own-resource.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Own author protected resource'),
    });
    await library.getByRole('button', { name: 'Загрузить ресурс', exact: true }).click();
    await expect(
      library.getByText('Файл проверен. Укажите основания прав перед выпуском.', { exact: true }),
    ).toBeVisible();
    await expect(
      library.getByText('Права неизвестны — выпуск заблокирован', { exact: true }),
    ).toBeVisible();
    const form = library.getByRole('form', { name: 'Основания прав' });
    await form.getByLabel('Правообладатель', { exact: true }).fill('Own author');
    await form.getByLabel('Территории').fill('*');
    await form.getByLabel('Каналы').fill('web');
    await form.getByLabel('Действует с').fill('2026-01-01');
    await form.getByLabel('Действует до').fill('2099-01-01');
    const evidence = await form
      .getByLabel('Подтверждающий ресурс')
      .locator('option')
      .nth(1)
      .getAttribute('value');
    await form.getByLabel('Подтверждающий ресурс').selectOption(evidence!);
    await form.getByRole('button', { name: 'Сохранить новую версию прав' }).click();
    await expect(library.getByText('Основания прав сохранены', { exact: true })).toBeVisible();
    const link = library.getByRole('link', { name: 'Скачать own-resource.txt' });
    const href = await link.getAttribute('href');
    const downloaded = await context.request.get(base + href);
    assert.equal(downloaded.status(), 200);
    assert.equal(await downloaded.text(), 'Own author protected resource');
    await setCookie(otherCookie);
    assert.equal((await context.request.get(base + href)).status(), 403);
    assert.equal(
      (await context.request.get(base + '/v1/resources?projectId=' + project.id)).status(),
      403,
    );
  } finally {
    await context.close();
    await browser.close();
  }
}
