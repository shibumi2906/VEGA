import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { createApplication } from '../../apps/api/dist/http/application.js';

test('admin can enter, replace and remove OpenAI key; members have no admin tab (mock API)', async () => {
  const app = await createApplication({ ready: async () => true, webDirectory: 'apps/web/dist' });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  // Serve the actual built UI through in-process HTTP injection; no network or DB required.
  await page.route('https://vega-ui.test/**', async (route) => {
    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({
        method: 'GET',
        url: new URL(route.request().url()).pathname,
      });
    await route.fulfill({
      status: response.statusCode,
      headers: response.headers as Record<string, string>,
      body: response.rawPayload,
    });
  });
  let role = 'admin';
  let configured = false;
  let version = 0;
  let failNextSave = false;
  const projectId = '00000000-0000-4000-8000-000000000001';
  const geminiKey = 'AQ.syntheticGeminiKeyForBrowserOnly';
  let geminiSaved = false;
  const sent: string[] = [];
  const status = () => ({
    configured,
    version,
    updatedAt: null,
    storageAvailable: true,
    verification: 'not_checked',
  });
  await page.route('**/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const reply = (json: unknown, code = 200) =>
      route.fulfill({ status: code, contentType: 'application/json', body: JSON.stringify(json) });
    if (path === '/v1/identity/session')
      return reply({
        userId: 'synthetic-user',
        organizationId: 'synthetic-org',
        sessionId: 'synthetic-session',
        securityVersion: 1,
        role,
        csrfToken: 'synthetic-csrf',
      });
    if (path === '/v1/identity/mfa/status')
      return reply({ enabled: true, required: true, verified: true });
    if (path === '/v1/identity/sessions') return reply({ items: [] });
    if (path === '/v1/projects')
      return reply({ items: [{ id: projectId, name: 'Пилот', status: 'active' }] });
    if (path === '/v1/admin/ai/gemini-key') {
      if (request.method() === 'POST') {
        assert.equal(request.headers()['x-csrf-token'], 'synthetic-csrf');
        assert.equal(request.headers()['if-match'], '"v0"');
        assert.deepEqual(request.postDataJSON(), {
          apiKey: geminiKey,
          projectId,
          expectedVersion: 0,
        });
        geminiSaved = true;
      }
      return reply({
        ...status(),
        configured: geminiSaved,
        projectId: geminiSaved ? projectId : null,
        version: Number(geminiSaved),
      });
    }
    if (path.startsWith('/v1/admin/ai/openai-key')) {
      if (request.method() === 'GET') return reply(status());
      const body = request.postDataJSON();
      assert.equal(request.headers()['x-csrf-token'], 'synthetic-csrf');
      assert.equal(request.headers()['if-match'], `"v${version}"`);
      assert.equal(body.expectedVersion, version);
      if (failNextSave) {
        failNextSave = false;
        return reply({ error: { code: 'AI_CREDENTIAL_VERSION_CONFLICT' } }, 409);
      }
      if (path.endsWith('/remove')) configured = false;
      else {
        sent.push(body.apiKey);
        configured = true;
      }
      version++;
      return reply(status());
    }
    return reply({ error: { code: 'UNEXPECTED_TEST_REQUEST' } }, 404);
  });
  const key = 'sk-proj-' + 'synthetic-ui-only'.repeat(4);
  try {
    await page.goto('https://vega-ui.test/');
    await page.getByRole('button', { name: 'Администрирование', exact: true }).click();
    await expect(page.getByText('API-ключ не задан.', { exact: true })).toBeVisible();
    const input = page.getByLabel('OPENAI_API_KEY', { exact: true });
    await expect(input).toHaveAttribute('type', 'password');
    await input.fill(key);
    await page.getByRole('button', { name: 'Сохранить ключ', exact: true }).click();
    await expect(input).toHaveValue('');
    await expect(
      page.getByText('API-ключ сохранён. Доступ к OpenAI ещё не проверен.', { exact: true }),
    ).toBeVisible();
    assert.deepEqual(sent, [key]);
    assert.ok(!(await page.locator('body').innerText()).includes(key));
    assert.ok(
      !(
        await page.evaluate(() =>
          JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }),
        )
      ).includes(key),
    );
    failNextSave = true;
    await input.fill(key);
    await page.getByRole('button', { name: 'Сохранить новый ключ', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Настройки изменил другой администратор');
    await expect(input).toHaveValue('');
    await page.getByRole('button', { name: 'Обновить статус', exact: true }).click();
    await input.fill(key + '-replacement');
    await page.getByRole('button', { name: 'Сохранить новый ключ', exact: true }).click();
    await expect.poll(() => sent.length).toBe(2);
    await expect(input).toHaveValue('');
    await mkdir('artifacts/admin-openai', { recursive: true });
    await page.screenshot({ path: 'artifacts/admin-openai/settings.png', fullPage: true });
    await page.getByRole('button', { name: 'Удалить ключ', exact: true }).click();
    await page.getByRole('button', { name: 'Отмена', exact: true }).click();
    assert.equal(configured, true);
    await page.getByRole('button', { name: 'Удалить ключ', exact: true }).click();
    await page.getByRole('button', { name: 'Подтвердить удаление', exact: true }).click();
    await expect(page.getByText('API-ключ не задан.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Gemini', exact: true }).click();
    const geminiInput = page.getByLabel('Ключ Gemini API', { exact: true });
    await expect(page.getByLabel('Проект для генерации')).toHaveValue(projectId);
    await expect(geminiInput).toHaveAttribute('type', 'password');
    await geminiInput.fill(geminiKey);
    await page.getByRole('button', { name: 'Сохранить ключ Gemini', exact: true }).click();
    await expect(geminiInput).toHaveValue('');
    await expect(
      page.getByText('Ключ Gemini сохранён для проекта «Пилот».', { exact: false }),
    ).toBeVisible();
    await expect(
      page.getByText('API-ключ сохранён. Доступ к Gemini ещё не проверен.', { exact: true }),
    ).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: 'Gemini', exact: true }).click();
    await expect(
      page.getByText('API-ключ сохранён. Доступ к Gemini ещё не проверен.', { exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'OpenAI', exact: true }).click();
    await expect(page.getByText('API-ключ не задан.', { exact: true })).toBeVisible();
    role = 'member';
    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Аккаунт и безопасность', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Администрирование', exact: true })).toHaveCount(
      0,
    );
  } finally {
    await browser.close();
    await app.close();
  }
});
