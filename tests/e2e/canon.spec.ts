import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { Seeds, type Actor, type IdentityService } from '../../packages/application/dist/index.js';
import type { Pool } from '../../packages/persistence/src/index.js';
import { jobFixture } from '../recovery/jobs/leases.js';
export async function verifyCanonUI(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  base: string,
  cookie: string,
) {
  const f = await jobFixture(pool, identity, actor),
    seeds = new Seeds(f.jobs.projects);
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
    const section = page.getByRole('region', { name: 'Замысел и канон' });
    await section
      .getByLabel('Синопсис', { exact: true })
      .fill('One synopsis, no mandatory world or character fields');
    await section.getByRole('button', { name: 'Сохранить замысел' }).click();
    await expect(
      section.getByText('Замысел сохранён — введённые пользователем сведения'),
    ).toBeVisible();
    const saved = await seeds.list(actor, f.projectId);
    await seeds.propose(actor, f.projectId, {
      seedId: saved.seeds[0]!.id,
      origin: 'ai',
      source: 'Explicit test proposal',
      significant: true,
      statement: 'Maybe hero is 18',
    });
    await section.getByRole('button', { name: 'Обновить канон' }).click();
    const assumption = section.getByRole('form', { name: 'Допущение' });
    await expect(assumption).toContainText('Предложение AI');
    await assumption.getByLabel('Текст допущения').fill('Hero is 24, corrected by user');
    await assumption.getByRole('button', { name: 'Изменить допущение' }).click();
    await expect(assumption).toContainText('решение: changed');
    await section.getByRole('button', { name: 'Создать ветку канона' }).click();
    await expect(
      section.getByRole('combobox', { name: 'Ветка канона', exact: true }),
    ).toBeVisible();
    await section.getByRole('button', { name: 'Создать снимок предложений' }).click();
    await expect(section.getByRole('heading', { name: 'Снимок предложений' })).toBeVisible();
    await section.getByRole('button', { name: /Открыть снимок/ }).click();
    await expect(section.getByLabel('Версия канона')).toContainText('Hero is 24');
    const proposal = (await seeds.list(actor, f.projectId)).assumptions[0]!;
    assert.equal(proposal.origin, 'ai');
    assert.equal(proposal.decision, 'changed');
  } finally {
    await context.close();
    await browser.close();
  }
}
