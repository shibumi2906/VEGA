import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { createApplication } from '../../apps/api/dist/http/application.js';

test('creative workspace: formats, real request shape, saved editing, studios and responsive design (mock API)', async () => {
  const app = await createApplication({ ready: async () => true, webDirectory: 'apps/web/dist' });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const projectId = '00000000-0000-4000-8000-000000000001';
  const requests: string[] = [];
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('https://vega-design.test/**', async (route) => {
    const res = await app
      .getHttpAdapter()
      .getInstance()
      .inject({ method: 'GET', url: new URL(route.request().url()).pathname });
    if (new URL(route.request().url()).pathname === '/')
      assert.equal(res.headers['cache-control'], 'no-store');
    await route.fulfill({
      status: res.statusCode,
      headers: res.headers as Record<string, string>,
      body: res.rawPayload,
    });
  });
  let savedText = '# Свет в городе\n\n## Начало\n\nГотовый текст для ролика.';
  let revision = '00000000-0000-4000-8000-000000000010';
  let input: Record<string, unknown> = {};
  let created = false;
  const workId = '00000000-0000-4000-8000-000000000101';
  const branchId = '00000000-0000-4000-8000-000000000102';
  const assetVersion = '00000000-0000-4000-8000-000000000103';
  const styleVersion = '00000000-0000-4000-8000-000000000104';
  const comicId = '00000000-0000-4000-8000-000000000105';
  let bookNodes = [
    { id: 'root', parentId: null, kind: 'root', position: 0, data: { type: 'book' } },
    { id: 'part', parentId: 'root', kind: 'beat', position: 0, data: { type: 'part' } },
    {
      id: 'chapter',
      parentId: 'part',
      kind: 'scene',
      position: 0,
      data: { type: 'chapter', title: 'Глава' },
    },
  ];
  let comicDocument:
    | {
        title: string;
        issues: { chapters: { pages: { panels: { id: string }[] }[] }[] }[];
        imageLayers: { assetVersionId: string }[];
      }
    | undefined;
  let comicVersion = 0;
  let statusReads = 0;
  const artifacts = () => [
    {
      workId: '00000000-0000-4000-8000-000000000011',
      format: 'short_video',
      title: 'Свет в городе',
      revisionId: revision,
      text: savedText,
    },
    {
      workId: '00000000-0000-4000-8000-000000000012',
      format: 'comic',
      title: 'Комикс о свете',
      revisionId: revision,
      text: '# Комикс\n\n## Страница 1\n\nПанели и реплики.',
    },
  ];
  await page.route('**/v1/**', async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    requests.push(path);
    const reply = (body: unknown) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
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
    if (path === '/v1/resources')
      return reply({
        items: [
          {
            versionId: assetVersion,
            uploadId: assetVersion,
            name: 'Общая иллюстрация',
            state: 'clean',
            mime: 'image/png',
          },
        ],
      });
    if (path.endsWith('/text-documents'))
      return reply({ items: [{ workId, branchId, title: 'Книга' }] });
    if (path.endsWith('/books')) return reply({ workId, branchId });
    if (path.endsWith('/book')) {
      if (req.method() === 'POST') bookNodes = req.postDataJSON().nodes;
      return reply({
        id: 'book-revision',
        nodes: bookNodes,
        canEdit: true,
        chapters: [],
        approvals: [],
      });
    }
    if (path.endsWith('/visual/bibles'))
      return reply({ items: [{ id: styleVersion, title: 'Стиль', approved: true, version: 1 }] });
    if (path.endsWith('/visual/comics')) {
      if (req.method() === 'POST') {
        assert.equal(req.postDataJSON().expectedVersion, comicVersion);
        comicDocument = req.postDataJSON().document;
        comicVersion++;
        return reply({ id: comicId, version: comicVersion });
      }
      return reply({
        items: comicVersion
          ? [{ id: comicId, title: comicDocument?.title, version: comicVersion }]
          : [],
      });
    }
    if (path.endsWith('/visual/comics/' + comicId))
      return reply({
        id: comicId,
        comic_id: comicId,
        version: comicVersion,
        document: comicDocument,
        canEdit: true,
        imageLayers: [],
        issues: [],
      });
    if (
      path === '/v1/identity/sessions' ||
      path === '/v1/identity/members' ||
      path === '/v1/access/grants'
    )
      return reply({ items: [] });
    if (path === `/v1/projects/${projectId}`)
      return reply({
        id: projectId,
        name: 'Свет в городе',
        version: 1,
        status: 'active',
        rights_holder_kind: 'person',
        rights_holder_name: 'Автор',
        approver_membership_id: 'test',
        members: [],
        approvalsPaused: false,
        canManage: true,
      });
    if (path === `/v1/projects/${projectId}/creative/sources/extract`) {
      assert.equal(req.headers()['x-csrf-token'], 'test-csrf');
      assert.equal(req.postDataJSON().filename, 'heroes.md');
      assert.match(Buffer.from(req.postDataJSON().base64, 'base64').toString('utf8'), /Лирия/);
      return reply({
        filename: 'heroes.md',
        text: 'Лирия — тигрица, спутница Йорста.',
        ocr: false,
        warnings: [],
      });
    }
    if (path === `/v1/projects/${projectId}/creative`) {
      if (req.method() === 'POST') {
        const body = req.postDataJSON();
        assert.equal(req.headers()['x-csrf-token'], 'test-csrf');
        assert.match(body.requestKey, /^[a-f0-9-]{36}$/);
        input = body.input;
        created = true;
        return reply({ id: 'request-1', state: 'queued' });
      }
      return reply({
        enabled: true,
        configured: true,
        model: 'gpt-6.1-sol',
        quota: {
          limit: 200000,
          used: created ? 1200 : 0,
          reserved: 0,
          remaining: created ? 198800 : 200000,
          reset: '00:00 UTC',
        },
        items: created
          ? [
              {
                id: 'request-1',
                state: 'completed',
                topic: input.topic,
                formats: input.formats,
                created_at: new Date().toISOString(),
                error_code: null,
              },
            ]
          : [],
      });
    }
    if (path.endsWith('/creative/request-1')) {
      statusReads++;
      const state = statusReads === 1 ? 'sending' : statusReads === 2 ? 'received' : 'completed';
      return reply({
        id: 'request-1',
        state,
        input,
        errorCode: null,
        inputTokens: 400,
        outputTokens: 800,
        artifacts: state === 'completed' ? artifacts() : [],
      });
    }
    if (path.includes('/creative/request-1/artifacts/') && req.method() === 'POST') {
      assert.equal(req.postDataJSON().expectedRevision, revision);
      savedText = req.postDataJSON().text;
      revision = '00000000-0000-4000-8000-000000000020';
      return reply({ id: revision });
    }
    return route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'UNEXPECTED_TEST_ROUTE', path } }),
    });
  });
  try {
    await page.goto('https://vega-design.test/?project=' + projectId);
    await expect(page.getByRole('heading', { name: 'Что создадим сегодня?' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Библиотека файлов', exact: true })).toHaveCount(
      0,
    );
    await expect(page.locator('.creative-format-grid').getByRole('checkbox')).toHaveCount(12);
    await mkdir('artifacts/creative-studio', { recursive: true });
    await page.screenshot({
      path: 'artifacts/creative-studio/workspace-desktop.png',
      fullPage: true,
    });
    await page
      .getByLabel('Тема или задача', { exact: true })
      .fill('История о дружбе двух городских фонарей');
    await page.getByRole('checkbox', { name: /Комикс/ }).check();
    await page.getByRole('checkbox', { name: /^Сценарий/ }).check();
    await page.getByLabel('Файл с материалами').setInputFiles({
      name: 'heroes.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from('Лирия — тигрица.'),
    });
    await expect(page.getByLabel('Текст из файла')).toHaveValue(
      'Лирия — тигрица, спутница Йорста.',
    );
    await expect(
      page.getByRole('button', { name: 'Уточнить и создать', exact: false }),
    ).toBeDisabled();
    await page.getByRole('button', { name: 'Добавить текст к заданию', exact: true }).click();
    await page.getByRole('button', { name: 'Уточнить и создать', exact: false }).click();
    const briefDialog = page.getByRole('dialog', { name: 'Давайте уточним задумку' });
    await expect(briefDialog).toBeVisible();
    assert.equal(created, false, 'Opening questions must not start a paid request');
    await expect(
      briefDialog.getByLabel('Сколько страниц и панелей нужно?', { exact: false }),
    ).toBeVisible();
    await expect(
      briefDialog.getByLabel('Для кого книга и какой должна быть первая глава?', { exact: true }),
    ).toHaveCount(0);
    await briefDialog
      .getByLabel('Сколько страниц и панелей нужно?')
      .fill('4 страницы по 4 панели, полный текст реплик и описание каждой панели.');
    const short = briefDialog.getByRole('group', { name: 'Короткий ролик', exact: true });
    const episode = briefDialog.getByRole('group', { name: 'Сценарий', exact: true });
    await short.getByLabel('Хронометраж, секунд', { exact: true }).fill('60');
    await episode.getByLabel('Хронометраж, секунд', { exact: true }).fill('600');
    await short
      .getByLabel('Кто будет смотреть или читать?', { exact: true })
      .fill('Зрители Shorts');
    await episode
      .getByLabel('Кто будет смотреть или читать?', { exact: true })
      .fill('Зрители сериала');
    await episode
      .getByLabel('Какой объём и жанр сценария?', { exact: true })
      .fill('Полная серия на 10 минут, 6 сцен, семейная комедия.');
    await expect(
      briefDialog
        .getByRole('group', { name: 'Комикс', exact: true })
        .getByLabel('Хронометраж, секунд', { exact: true }),
    ).toHaveCount(0);
    await page.screenshot({ path: 'artifacts/creative-studio/clarifications-desktop.png' });
    await briefDialog.getByRole('button', { name: 'Посмотреть задание' }).click();
    await expect(page.getByRole('dialog', { name: 'Что будет создано' })).toContainText(
      '4 страницы по 4 панели',
    );
    const review = page.getByRole('dialog', { name: 'Что будет создано' });
    await expect(review.locator('li').filter({ hasText: 'Короткий ролик' })).toContainText(
      '60 секунд',
    );
    await expect(review.locator('li').filter({ hasText: 'Сценарий' })).toContainText('600 секунд');
    await review.getByRole('button', { name: 'Назад к ответам' }).click();
    await expect(episode.getByLabel('Хронометраж, секунд', { exact: true })).toHaveValue('600');
    await expect(short.getByLabel('Хронометраж, секунд', { exact: true })).toHaveValue('60');
    await briefDialog.getByRole('button', { name: 'Посмотреть задание' }).click();
    assert.equal(created, false, 'Reviewing the brief must not start generation');
    await page.getByRole('button', { name: 'Подтвердить и создать тексты' }).click();
    await expect(page.getByRole('heading', { name: 'Сохраняем ваши материалы' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Готово к работе' })).toBeVisible();
    assert.ok(statusReads >= 3, 'Polling must continue through received until completed');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Готово к работе' })).toBeVisible();
    assert.deepEqual(input.formats, ['short_video', 'comic', 'screenplay']);
    const preferences = input.formatPreferences as Record<
      string,
      { durationSeconds?: number; audience: string }
    >;
    assert.equal(preferences.short_video!.durationSeconds, 60);
    assert.equal(preferences.screenplay!.durationSeconds, 600);
    assert.equal(preferences.short_video!.audience, 'Зрители Shorts');
    assert.equal(preferences.screenplay!.audience, 'Зрители сериала');
    assert.equal(preferences.comic!.durationSeconds, undefined);
    assert.match(input.sourceText as string, /Источник: heroes.md/);
    assert.match(input.sourceText as string, /Лирия — тигрица/);
    assert.match(
      (input.formatRequirements as Record<string, string>).comic!,
      /4 страницы по 4 панели/,
    );
    await page.getByRole('button', { name: 'Редактировать', exact: true }).click();
    await page
      .getByRole('textbox', { name: 'Текст материала' })
      .fill(savedText + '\n\nНовая сцена.');
    await page.getByRole('button', { name: 'Сохранить версию', exact: true }).click();
    await expect(page.getByText('Новая версия сохранена.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Просмотр', exact: true }).click();
    await expect(page.locator('.creative-prose')).toContainText('Новая сцена.');
    await page.screenshot({ path: 'artifacts/creative-studio/result-desktop.png', fullPage: true });
    await page.getByRole('button', { name: '+ Новая задача', exact: true }).click();
    await expect(page.getByLabel('Тема или задача', { exact: true })).toHaveValue('');
    await expect(page.getByRole('heading', { name: 'Готово к работе' })).toHaveCount(0);
    assert.equal(new URL(page.url()).searchParams.get('request'), null);
    await page.reload();
    await expect(page.getByLabel('Тема или задача', { exact: true })).toHaveValue('');
    await expect(page.getByRole('heading', { name: 'Готово к работе' })).toHaveCount(0);
    await expect(
      page.getByText('История о дружбе двух городских фонарей', { exact: true }),
    ).toBeVisible();
    await page.getByLabel('Тема или задача', { exact: true }).fill('Другая тема');
    await page.getByRole('button', { name: 'Создать материал', exact: false }).click();
    await expect(page.getByLabel('Тема или задача', { exact: true })).toHaveValue('');
    await page.getByRole('button', { name: 'Творческие студии', exact: false }).click();
    await expect(
      page.getByRole('heading', { name: 'Творческие студии', exact: true }),
    ).toBeVisible();
    await expect(page.locator('.studio-card')).toHaveCount(13);
    await page.screenshot({
      path: 'artifacts/creative-studio/studios-desktop.png',
      fullPage: true,
    });
    assert.ok(
      !requests.some((path) => path.includes('/ai/plans') || path.includes('/assets')),
      'Hidden old panels must not fetch or mount by default',
    );
    for (const [name, section] of [
      ['Иллюстрированная книга', 'books'],
      ['Раскраска', 'coloring'],
      ['Комикс', 'comics'],
      ['Отдельное изображение', 'image'],
    ]) {
      await page.getByRole('button', { name: 'Готовая продукция', exact: false }).click();
      await expect(page.getByRole('heading', { name: 'Что вы хотите получить?' })).toBeVisible();
      await page.locator('.studio-card').filter({ hasText: name! }).click();
      assert.equal(new URL(page.url()).searchParams.get('section'), section);
      assert.equal(new URL(page.url()).searchParams.get('project'), projectId);
      if (section === 'books') {
        await page.getByRole('button', { name: 'Создать книгу', exact: true }).click();
        await page.getByLabel('Открыть рукопись', { exact: true }).selectOption(branchId);
        await page.getByRole('button', { name: 'Добавить иллюстрацию' }).click();
        await page.getByLabel('Версия иллюстрации').selectOption(assetVersion);
        await page.getByLabel('Описание иллюстрации').fill('Иллюстрация к книге');
        await page.getByRole('button', { name: 'Сохранить рукопись' }).click();
        await expect
          .poll(() => bookNodes.find((node) => node.data.type === 'illustration')?.data)
          .toMatchObject({ assetVersionId: assetVersion, alt: 'Иллюстрация к книге' });
      }
      if (section === 'comics') {
        await page.getByRole('button', { name: 'Создать comic', exact: true }).click();
        await expect.poll(() => comicVersion).toBe(1);
        const panel = comicDocument!.issues[0]!.chapters[0]!.pages[0]!.panels[0]!.id;
        await page.getByRole('button', { name: 'Панель ' + panel, exact: true }).click();
        await page.getByLabel('Изображение из библиотеки').selectOption(assetVersion);
        await page.getByLabel('Утверждённый визуальный стиль').selectOption(styleVersion);
        await page.getByRole('button', { name: 'Добавить изображение в панель' }).click();
        await expect.poll(() => comicDocument?.imageLayers[0]?.assetVersionId).toBe(assetVersion);
      }
    }
    await page.getByRole('button', { name: 'Создать материал', exact: false }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('heading', { name: 'Что создадим сегодня?' })).toBeVisible();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.getByLabel('Тема или задача', { exact: true }).fill('Проверка мобильного окна');
    await page.getByRole('button', { name: 'Уточнить и создать', exact: false }).click();
    await expect(page.getByRole('dialog', { name: 'Давайте уточним задумку' })).toBeVisible();
    assert.ok(
      await page.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    await page.screenshot({ path: 'artifacts/creative-studio/clarifications-mobile.png' });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.screenshot({
      path: 'artifacts/creative-studio/workspace-mobile.png',
      fullPage: true,
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await app.close();
  }
});
