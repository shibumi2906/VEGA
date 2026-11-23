import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import type { Actor, CreativeStudio } from '../../packages/application/dist/index.js';
import type { NativeRef } from '../../packages/domain/dist/index.js';

/** Real editors + PostgreSQL + protected HTTP. Only model generation is synthetic. */
export async function verifyNativeStudioPanels(
  studio: CreativeStudio,
  actor: Actor,
  projectId: string,
  refs: NativeRef[],
  base: string,
  cookie: string,
) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 1440, height: 1100 },
  });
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
  const page = await context.newPage(),
    errors: string[] = [],
    proof: unknown[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/creative/native/propose', async (route) => {
    const request = route.request();
    assert.equal(request.method(), 'POST');
    assert.ok(request.headers()['x-csrf-token']);
    const result = await studio.native.propose(actor, projectId, request.postDataJSON());
    await studio.execute(actor, projectId, result.id);
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(result),
    });
  });
  const sections: Record<NativeRef['kind'], string> = {
    screenplay: 'text',
    book: 'books',
    director: 'director',
    comic: 'comics',
    education: 'education',
    teacher: 'education',
    narrative: 'interactive',
    product: 'products',
    coloring: 'coloring',
    bible: 'visual',
    storyboard: 'storyboard',
    timeline: 'media',
    layout: 'layout',
  };
  async function open(ref: NativeRef) {
    await page.goto(base + `/?project=${projectId}&section=${sections[ref.kind]}`);
    if (ref.kind === 'screenplay') {
      const title = await studio.works.projects.run(
        actor,
        async (c) =>
          (
            await c.query<{ title: string }>(
              'SELECT title FROM works WHERE organization_id=$1 AND project_id=$2 AND id=$3',
              [actor.organizationId, projectId, ref.workId],
            )
          ).rows[0]!.title,
      );
      await page.getByRole('button', { name: 'История и чтение: ' + title, exact: true }).click();
    } else {
      const target =
        ref.kind === 'book' || ref.kind === 'director'
          ? ref.branchId!
          : ref.kind === 'teacher'
            ? refs.find((r) => r.kind === 'education')!.id
            : ref.id;
      await page
        .locator('select')
        .filter({ has: page.locator(`option[value="${target}"]`) })
        .first()
        .selectOption(target);
      if (ref.kind === 'teacher') {
        await page.getByLabel('ID ключа преподавателя', { exact: true }).fill(ref.id);
        await page.getByRole('button', { name: 'Открыть teacher key', exact: true }).click();
      }
    }
    if (ref.kind === 'timeline')
      await page.getByRole('button', { name: 'Получить блокировку', exact: true }).click();
    const panel =
      ref.kind === 'teacher'
        ? page.locator('.native-refinement').last()
        : page.locator('.native-refinement').first();
    await panel.locator('summary').first().click();
    return panel;
  }
  try {
    for (const ref of refs) {
      const initial = await studio.native.source(actor, projectId, ref);
      const panel = await open(ref);
      await panel.locator('.native-field-list input[type=checkbox]').first().check();
      await panel
        .getByLabel('Замечания к документу', { exact: true })
        .fill('Уточнить текст ' + ref.kind);
      await panel
        .getByRole('button', { name: 'Предложить изменения документа', exact: true })
        .click();
      await panel
        .getByText('Уточнить текст ' + ref.kind + ' · На рассмотрении', { exact: false })
        .click();
      await expect(panel.locator('.creative-comparison:visible').first()).toContainText(
        '— уточнено',
      );
      assert.equal((await studio.native.source(actor, projectId, ref)).headId, ref.id);
      await panel.getByRole('button', { name: 'Принять изменения документа', exact: true }).click();
      await expect
        .poll(async () => (await studio.native.source(actor, projectId, ref)).headId)
        .not.toBe(ref.id);
      const accepted = (await studio.native.source(actor, projectId, ref)).headId;
      await panel.getByLabel('История документа', { exact: true }).selectOption(ref.id);
      await panel
        .getByRole('button', { name: 'Восстановить документ новой версией', exact: true })
        .click();
      await expect
        .poll(async () => (await studio.native.source(actor, projectId, ref)).headId)
        .not.toBe(accepted);
      const restored = await studio.native.source(actor, projectId, ref);
      assert.notEqual(restored.headId, ref.id);
      const exact = await studio.native.source(actor, projectId, { ...ref, id: restored.headId });
      assert.deepEqual(
        exact.fields.map((f) => f.text),
        initial.fields.map((f) => f.text),
        ref.kind + ' restored text',
      );
      await mkdir('artifacts/native-studios', { recursive: true });
      await page.screenshot({ path: `artifacts/native-studios/${ref.kind}.png`, fullPage: true });
      proof.push({
        kind: ref.kind,
        source: ref.id,
        accepted,
        restored: restored.headId,
        compare: true,
        roundtrip: true,
      });
      // Subsequent editor loads and teacher-key bindings must use the actual current revision.
      ref.id = restored.headId;
    }
    assert.deepEqual(errors, []);
    await writeFile(
      'artifacts/native-studios/proof.json',
      JSON.stringify(
        { provider: 'synthetic', browser: 'Chrome', database: 'vega_test', results: proof },
        null,
        2,
      ),
    );
  } catch (e) {
    await mkdir('artifacts/native-studios', { recursive: true });
    await page.screenshot({ path: 'artifacts/native-studios/failure.png', fullPage: true });
    await writeFile('artifacts/native-studios/failure.html', await page.content());
    throw e;
  } finally {
    await browser.close();
  }
}
