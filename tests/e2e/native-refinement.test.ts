import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { createApplication } from '../../apps/api/dist/http/application.js';
import { narrativeTemplate, nativeFields } from '../../packages/domain/dist/index.js';
import { randomUUID } from 'node:crypto';

test('native editor compares changes, preserves manual edits and restores real version references (mock API)', async () => {
  const app = await createApplication({ ready: async () => true, webDirectory: 'apps/web/dist' });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const projectId = randomUUID(),
    oldId = randomUUID(),
    nextId = randomUUID(),
    restoredId = randomUUID();
  const root = `/v1/projects/${projectId}`,
    base = root + '/narratives',
    native = root + '/creative/native';
  const before = narrativeTemplate(randomUUID);
  before.title = 'Маяк';
  const after = structuredClone(before);
  after.title = 'Тихий маяк';
  let head = oldId,
    proposed = false,
    accepted = false,
    posts = 0;
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://vega-native.test/**', async (route) => {
    const response = await app
      .getHttpAdapter()
      .getInstance()
      .inject({ method: 'GET', url: new URL(route.request().url()).pathname });
    await route.fulfill({
      status: response.statusCode,
      headers: response.headers as Record<string, string>,
      body: response.rawPayload,
    });
  });
  await page.route('**/v1/**', async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    const reply = (body: unknown) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    if (req.method() === 'POST') assert.equal(req.headers()['x-csrf-token'], 'csrf');
    if (path === '/v1/identity/session')
      return reply({
        userId: 'user',
        organizationId: 'org',
        sessionId: 'session',
        securityVersion: 1,
        role: 'admin',
        csrfToken: 'csrf',
      });
    if (path === '/v1/identity/mfa/status')
      return reply({ enabled: false, required: false, verified: false });
    if (path === root)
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
    if (path === base)
      return reply({
        items: [
          {
            id: head,
            title: head === nextId ? after.title : before.title,
            version: head === oldId ? 1 : 2,
          },
        ],
      });
    if (path.startsWith(base + '/'))
      return reply({
        id: head,
        document_id: oldId,
        document: head === nextId ? after : before,
        version: head === oldId ? 1 : 2,
        canonical_hash: head,
        approved: false,
        analysis: [],
      });
    if (path === native + '/source') {
      const ref = req.postDataJSON().ref,
        doc = ref.id === nextId ? after : before;
      return reply({
        ref,
        document: doc,
        fields: nativeFields('narrative', doc),
        hash: ref.id,
        headId: head,
        headHash: head,
        structureHash: 'same-protected-structure',
      });
    }
    if (path === native + '/history')
      return reply({
        versions: [
          { kind: 'narrative', id: head },
          ...(head === oldId ? [] : [{ kind: 'narrative', id: oldId }]),
        ],
        requests: [],
        proposals: proposed
          ? [
              {
                id: 'proposal',
                state: accepted ? 'accepted' : 'proposed',
                feedback: 'Уточнить название',
                stale: false,
                resultRef: accepted ? { kind: 'narrative', id: nextId } : null,
                warnings: { factChecks: [], assumptions: [] },
                changes: [{ label: 'Название', before: before.title, after: after.title }],
              },
            ]
          : [],
      });
    if (path === native + '/propose') {
      const b = req.postDataJSON();
      assert.deepEqual(b.operation.paths, ['/title']);
      assert.equal(b.operation.expectedHash, oldId);
      assert.equal(b.preferences.locale, 'ru');
      posts++;
      proposed = true;
      return reply({ id: 'proposal' });
    }
    if (path === native + '/decide') {
      assert.equal(head, oldId);
      assert.equal(req.postDataJSON().decision, 'accepted');
      accepted = true;
      head = nextId;
      return reply({ ref: { kind: 'narrative', id: head } });
    }
    if (path === native + '/restore') {
      const b = req.postDataJSON();
      assert.equal(b.expectedHead, nextId);
      assert.equal(b.ref.id, oldId);
      head = restoredId;
      return reply({ ref: { kind: 'narrative', id: head } });
    }
    return reply({ items: [] });
  });
  try {
    await page.goto(`https://vega-native.test/?project=${projectId}&section=interactive`);
    await page
      .locator('select')
      .filter({ has: page.locator(`option[value="${oldId}"]`) })
      .selectOption(oldId);
    await page.getByText('Доработать документ с ИИ', { exact: true }).click();
    const panel = page.locator('.native-refinement');
    await panel.getByRole('checkbox', { name: /^Название/ }).check();
    await panel.getByLabel('Замечания к документу', { exact: true }).fill('Уточнить название');
    const propose = panel.getByRole('button', {
      name: 'Предложить изменения документа',
      exact: true,
    });
    await expect(propose).toBeEnabled();
    const nativeTitle = page.getByRole('textbox', {
      name: 'Название ветвящегося сценария',
      exact: true,
    });
    await nativeTitle.fill('Ручная правка');
    await expect(propose).toBeDisabled();
    await nativeTitle.fill('Маяк');
    await expect(propose).toBeEnabled();
    await propose.click();
    assert.equal(head, oldId);
    await page.reload();
    await page
      .locator('select')
      .filter({ has: page.locator(`option[value="${oldId}"]`) })
      .selectOption(oldId);
    await page.getByText('Доработать документ с ИИ', { exact: true }).click();
    await panel.getByText('Уточнить название · На рассмотрении', { exact: false }).click();
    await expect(panel.locator('.creative-comparison')).toContainText('Тихий маяк');
    await panel.getByRole('button', { name: 'Принять изменения документа', exact: true }).click();
    await expect(nativeTitle).toHaveValue('Тихий маяк');
    await panel.getByLabel('История документа', { exact: true }).selectOption(oldId);
    await panel
      .getByRole('button', { name: 'Восстановить документ новой версией', exact: true })
      .click();
    await expect(nativeTitle).toHaveValue('Маяк');
    assert.equal(posts, 1);
    await mkdir('artifacts/native-refinement', { recursive: true });
    await page.screenshot({ path: 'artifacts/native-refinement/desktop.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await page.screenshot({ path: 'artifacts/native-refinement/mobile.png', fullPage: true });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await app.close();
  }
});
