import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { screenplayCorpus } from '../integration/works/screenplay.js';
import { parseScreenplay } from '../../packages/domain/dist/screenplay/index.js';
export async function verifyScreenplayUI(base: string, cookie: string, projectId: string) {
  const doc = screenplayCorpus();
  const browser = await chromium.launch({
    ...(process.env.CI ? {} : { channel: 'chrome' }),
    headless: true,
  });
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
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
    await page.goto(base + '/?project=' + projectId);
    const section = page.getByRole('region', { name: 'Редактор сценария' });
    await section.getByLabel('JSON сценария').fill(JSON.stringify(doc));
    await section.getByRole('button', { name: 'Импортировать JSON сценария' }).click();
    const editor = section.getByRole('textbox', { name: 'Сценарий', exact: true });
    await expect(editor.locator('[data-type="dual_dialogue"]')).toHaveCount(1);
    await expect(editor.locator('[data-type="hidden_note"]')).toContainText('PRIVATE NOTE');
    const action = editor.locator('[data-type="action"]').first();
    const id = await action.getAttribute('data-block-id');
    await action.click({ position: { x: 8, y: 8 } });
    await page.keyboard.press('Control+Alt+4');
    await expect(editor.locator('[data-block-id="' + id + '"]')).toHaveAttribute(
      'data-type',
      'dialogue',
    );
    await section.getByRole('button', { name: 'Экспортировать JSON сценария' }).click();
    const exported = parseScreenplay(await section.getByLabel('JSON сценария').inputValue());
    assert.ok(exported.content.some((n) => n.attrs?.id === id && n.type === 'dialogue'));
    await section.getByRole('button', { name: 'Обычный экспорт', exact: true }).click();
    await expect(section.getByLabel('Обычный экспорт')).not.toContainText('PRIVATE NOTE');
    await page.reload();
    await expect(
      section
        .getByRole('textbox', { name: 'Сценарий', exact: true })
        .locator('[data-type="hidden_note"]'),
    ).toContainText('PRIVATE NOTE');
  } finally {
    await context.close();
    await browser.close();
  }
}
