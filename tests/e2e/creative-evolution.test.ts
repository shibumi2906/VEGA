import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { createApplication } from '../../apps/api/dist/http/application.js';

test('serial setup and iterative revision survive reload, compare before accept, restore and confirm lessons (mock API)', async () => {
  const app = await createApplication({ ready: async () => true, webDirectory: 'apps/web/dist' });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const projectId = '00000000-0000-4000-8000-000000000001';
  const root = `/v1/projects/${projectId}/creative`;
  const workId = '00000000-0000-4000-8000-000000000002';
  const oldId = '00000000-0000-4000-8000-000000000003';
  let revision = oldId;
  const before = '# Маяк\n\nАнна передала ключ Борису.';
  const after = '# Маяк\n\nАнна молча передала ключ Борису.';
  let text = before;
  let input = {
    topic: 'Маяк',
    formats: ['screenplay'],
    locale: 'ru',
    style: 'Лаконично',
    audience: 'Взрослые',
    goal: 'История',
    durationSeconds: 30,
    sourceText: '',
  };
  let proposal = false;
  let accepted = false;
  let memory: Record<string, unknown>[] = [];
  let series: { id: string; name: string }[] = [];
  const uiErrors: string[] = [];
  let finishPdf: () => void = () => {};
  const pdfReady = new Promise<void>((resolve) => {
    finishPdf = resolve;
  });
  let failPdf = false;
  page.on('pageerror', (e) => uiErrors.push(e.message));
  await page.route('https://vega-evolution.test/**', async (route) => {
    const res = await app
      .getHttpAdapter()
      .getInstance()
      .inject({ method: 'GET', url: new URL(route.request().url()).pathname });
    await route.fulfill({
      status: res.statusCode,
      headers: res.headers as Record<string, string>,
      body: res.rawPayload,
    });
  });
  await page.route('**/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const reply = (body: unknown) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    if (req.method() === 'POST') assert.equal(req.headers()['x-csrf-token'], 'test-csrf');
    if (path === root + '/sources/extract') {
      const b = req.postDataJSON();
      assert.equal(b.filename, 'profile.pdf');
      assert.equal(Buffer.from(b.base64, 'base64').subarray(0, 5).toString(), '%PDF-');
      await pdfReady;
      if (failPdf)
        return route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'SESSION_REQUIRED' } }),
        });
      return reply({
        filename: b.filename,
        text: 'Маяк стоит на северном берегу.',
        rawText: '>< \nМаяк стоит на\nсеверном берегу.',
        normalization: { removedLines: 1, joinedLines: 1, uncertainLines: 0, rawFallback: false },
        ocr: true,
        warnings: [],
      });
    }
    if (path === '/v1/identity/session')
      return reply({
        userId: 'test-user',
        organizationId: 'test-org',
        sessionId: 'test-session',
        securityVersion: 1,
        role: 'admin',
        csrfToken: 'test-csrf',
      });
    if (path === '/v1/identity/mfa/status')
      return reply({ enabled: false, required: false, verified: false });
    if (['/v1/identity/sessions', '/v1/identity/members', '/v1/access/grants'].includes(path))
      return reply({ items: [] });
    if (path === `/v1/projects/${projectId}`)
      return reply({
        id: projectId,
        name: 'Маяк',
        version: 1,
        status: 'active',
        members: [],
        canManage: true,
        rights_holder_kind: 'person',
        rights_holder_name: 'Автор',
        approver_membership_id: 'test',
        approvalsPaused: false,
      });
    if (path === root)
      return reply({
        enabled: true,
        configured: true,
        model: 'gpt-6.1-sol',
        quota: { limit: 200000, used: 2000, reserved: 0, remaining: 198000, reset: '00:00 UTC' },
        items: [
          {
            id: 'request-1',
            topic: 'Маяк',
            formats: ['screenplay'],
            state: 'completed',
            created_at: new Date().toISOString(),
          },
        ],
      });
    if (path === root + '/request-1')
      return reply({
        id: 'request-1',
        state: 'completed',
        input,
        errorCode: null,
        inputTokens: 100,
        outputTokens: 100,
        artifacts: [
          {
            workId,
            format: 'screenplay',
            title: 'Маяк',
            revisionId: revision,
            text,
            sourceNodeId: workId,
            workState: 'working',
            workVersion: 1,
            hash: 'a'.repeat(64),
            brief: input,
          },
        ],
      });
    if (path.endsWith('/history'))
      return reply({
        revisions: [
          { id: oldId, created_at: '2026-10-25T10:00:00Z', text: before },
          { id: revision, created_at: '2026-10-25T11:00:00Z', text },
        ],
        proposals: proposal
          ? [
              {
                id: 'proposal-1',
                state: accepted ? 'accepted' : 'proposed',
                before_text: before,
                after_text: after,
                feedback: 'Добавить действие',
                result_revision: accepted ? revision : null,
              },
            ]
          : [],
        requests: proposal
          ? [{ id: 'proposal-1', state: 'completed', error_code: null, input }]
          : [],
      });
    if (path.endsWith('/refine')) {
      const b = req.postDataJSON();
      assert.deepEqual(b.input.formats, ['screenplay']);
      assert.equal(b.revisionId, revision);
      assert.equal(b.feedback, 'Добавить действие');
      input = b.input;
      proposal = true;
      return reply({ id: 'proposal-1', state: 'queued' });
    }
    if (path.endsWith('/decide')) {
      assert.equal(req.postDataJSON().decision, 'accepted');
      accepted = true;
      text = after;
      revision = '00000000-0000-4000-8000-000000000004';
      return reply({ revisionId: revision });
    }
    if (path.endsWith('/restore')) {
      assert.equal(req.postDataJSON().expectedRevision, revision);
      text = before;
      revision = '00000000-0000-4000-8000-000000000005';
      return reply({ id: revision });
    }
    if (path === root + '/memory') {
      if (req.method() === 'POST') {
        const b = req.postDataJSON();
        memory = [{ ...b, id: 'memory-1', version: b.expectedVersion ? b.expectedVersion + 1 : 1 }];
        return reply({ id: 'memory-1', version: memory[0]!.version });
      }
      return reply({ entries: memory });
    }
    if (path === root + '/series') {
      if (req.method() === 'POST') series = [{ id: workId, name: req.postDataJSON().name }];
      return reply(series);
    }
    return route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'UNEXPECTED_ROUTE', path } }),
    });
  });
  try {
    await page.goto('https://vega-evolution.test/?project=' + projectId);
    await expect(page.locator('.creative-prose')).toContainText('Анна передала ключ');
    await page.getByText('Доработать с ИИ и посмотреть историю', { exact: true }).click();
    await page.getByLabel('Уточнённая задача', { exact: true }).fill('Маяк — уточнённая задача');
    await page.getByLabel('Что изменить', { exact: true }).fill('Добавить действие');
    page.once('dialog', (dialog) => void dialog.dismiss());
    await page.getByRole('button', { name: '+ Новая задача', exact: true }).click();
    await expect(page.getByLabel('Что изменить', { exact: true })).toHaveValue('Добавить действие');
    await page.getByRole('button', { name: 'Предложить доработку', exact: true }).click();
    await page
      .getByText('Предложение: Добавить действие · На рассмотрении', { exact: false })
      .click();
    await expect(page.locator('.creative-comparison')).toContainText('молча');
    await expect(page.locator('.creative-prose')).not.toContainText('молча');
    await page.getByRole('button', { name: 'Принять предложение', exact: true }).click();
    await expect(page.locator('.creative-prose')).toContainText('молча');
    await page.reload();
    await page.getByText('Доработать с ИИ и посмотреть историю', { exact: true }).click();
    await expect(page.getByLabel('Уточнённая задача', { exact: true })).toHaveValue(
      'Маяк — уточнённая задача',
    );
    await page.getByLabel('Сохранённые версии', { exact: true }).selectOption(oldId);
    await page.getByRole('button', { name: 'Восстановить как новую версию', exact: true }).click();
    await expect(page.locator('.creative-prose')).not.toContainText('молча');
    await page.getByText('Память сериала и редакторский опыт', { exact: true }).click();
    await page
      .getByRole('button', { name: 'Предложить правило по этой версии', exact: true })
      .click();
    await page
      .getByLabel('Значение или текст правила', { exact: true })
      .fill('Передавать эмоции действиями');
    await page.getByLabel('Почему это важно', { exact: true }).fill('Убирает лишнее объяснение');
    await page.getByRole('button', { name: 'Сохранить предложение', exact: true }).click();
    await expect(page.locator('.creative-memory-entry')).toContainText('Предложено');
    await page.getByRole('button', { name: 'Проверить / изменить', exact: true }).click();
    await page.getByRole('button', { name: 'Подтвердить', exact: true }).click();
    await expect(page.locator('.creative-memory-entry')).toContainText('Подтверждено');
    await page.getByLabel('Произведение', { exact: true }).selectOption('serial');
    await page.getByLabel('Название нового сериала', { exact: true }).fill('Маяк: сериал');
    await page.getByRole('button', { name: 'Добавить сериал', exact: true }).click();
    await page.getByLabel('Сериал', { exact: true }).selectOption(workId);
    await expect(page.getByLabel('Сезон', { exact: true })).toHaveValue('1');
    const chooser = page.waitForEvent('filechooser');
    await page
      .getByRole('button', {
        name: 'Прикрепить PDF или другой файл к заданию сериала',
        exact: true,
      })
      .click();
    await (await chooser).setFiles('tests/fixtures/import/pdf/profile.pdf');
    await expect(
      page.getByRole('progressbar', { name: 'Извлечение текста из файла' }),
    ).toBeVisible();
    const processing = page
      .getByRole('status')
      .filter({ hasText: 'Обрабатываем файл «profile.pdf»' });
    await expect(processing).toBeVisible();
    await expect(processing).not.toContainText('Прошло 0 мин 0 с');
    await expect(page.getByLabel('Файл с материалами', { exact: true })).toBeDisabled();
    finishPdf();
    await expect(page.getByLabel('Текст из файла', { exact: true })).toHaveValue(
      'Маяк стоит на северном берегу.',
    );
    await expect(
      page.getByRole('button', { name: 'Уточнить и создать', exact: false }),
    ).toBeDisabled();
    await page.getByText('Исходный OCR до очистки', { exact: true }).click();
    await expect(page.getByLabel('Исходный OCR до очистки', { exact: true })).toHaveValue(/></);
    await page.getByRole('button', { name: 'Добавить текст к заданию', exact: true }).click();
    await expect(page.getByLabel('Исходный текст или ваши заметки', { exact: false })).toHaveValue(
      /Источник: profile.pdf/,
    );
    await expect(page.getByLabel('Исходный текст или ваши заметки', { exact: false })).toHaveValue(
      /Маяк стоит на северном берегу/,
    );

    failPdf = true;
    const retryPicker = page.waitForEvent('filechooser');
    await page
      .getByRole('button', {
        name: 'Прикрепить PDF или другой файл к заданию сериала',
        exact: true,
      })
      .click();
    await (await retryPicker).setFiles('tests/fixtures/import/pdf/profile.pdf');
    await expect(page.getByRole('alert').filter({ hasText: 'Сессия завершилась' })).toBeVisible();
    await expect(page.getByRole('progressbar', { name: 'Извлечение текста из файла' })).toHaveCount(
      0,
    );
    await page.getByText('Правила сериала', { exact: true }).click();
    await expect(
      page.getByText('Прошлое — только подтверждённые сведения выбранной ветки до текущей серии.', {
        exact: true,
      }),
    ).toBeVisible();
    await mkdir('artifacts/creative-evolution', { recursive: true });
    await page.screenshot({ path: 'artifacts/creative-evolution/desktop.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: 'artifacts/creative-evolution/mobile.png', fullPage: true });
    assert.deepEqual(uiErrors, []);
  } catch (error) {
    await mkdir('artifacts/creative-evolution', { recursive: true });
    await page.screenshot({ path: 'artifacts/creative-evolution/failure.png', fullPage: true });
    await writeFile('artifacts/creative-evolution/failure.html', await page.content());
    throw error;
  } finally {
    await browser.close();
    await app.close();
  }
});
