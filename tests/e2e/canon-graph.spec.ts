import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import type { Actor, IdentityService } from '../../packages/application/dist/index.js';
import type { Pool } from '../../packages/persistence/src/index.js';
import { verifyContinuity } from '../integration/canon/continuity.js';
export async function verifyCanonExplorer(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  base: string,
  cookie: string,
) {
  const f = await verifyContinuity(pool, identity, actor);
  await f.canon.fact(actor, f.projectId, {
    branchId: f.branchId,
    subjectVersionId: f.entity.versionId,
    predicate: 'knows',
    value: { type: 'entity', value: f.entity.versionId },
    time: { calendar: 'story', unit: 'year', from: 2000, to: null },
    sources: [{ kind: 'user', id: actor.userId }],
  });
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
    await page.goto(base + '/?project=' + f.projectId);
    const section = page.getByRole('region', { name: 'Граф и хронология' });
    await section.getByRole('button', { name: 'Открыть граф и хронологию' }).click();
    await section.getByRole('combobox', { name: 'Основная ветка графа' }).selectOption(f.branchId);
    const conflict = section.getByRole('article', { name: 'Конфликт fact_conflict' });
    await expect(conflict).toBeVisible();
    const first = conflict.getByRole('button', { name: 'Открыть первый источник' });
    await first.focus();
    await page.keyboard.press('Enter');
    await expect(section.getByLabel('Источник и версия')).toContainText('canon_fact_versions');
    const second = conflict.getByRole('button', { name: 'Открыть второй источник' });
    await second.focus();
    await page.keyboard.press('Enter');
    await expect(section.getByLabel('Источник и версия')).toContainText('door_color');
    assert.equal(
      await section.getByRole('img', { name: 'Граф отношений' }).getAttribute('data-edge-count'),
      await section
        .getByRole('table', { name: 'Таблица отношений' })
        .getAttribute('data-edge-count'),
    );
    const event = section.getByRole('form', { name: 'Событие Uses secret' });
    await event.getByLabel('Новое время события').fill('2022');
    await event.getByRole('button', { name: 'Перенести событие' }).click();
    await expect(event).toContainText('версия 2');
    await expect(section.getByRole('article', { name: 'Конфликт early_knowledge' })).toHaveCount(0);
  } finally {
    await context.close();
    await browser.close();
  }
}
