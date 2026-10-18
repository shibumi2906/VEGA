import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import {
  JobRecovery,
  type Actor,
  type IdentityService,
} from '../../packages/application/dist/index.js';
import type { Pool } from '../../packages/persistence/src/index.js';
import { jobFixture } from '../recovery/jobs/leases.js';
export async function verifyJobCenter(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  base: string,
  cookie: string,
  otherCookie: string,
) {
  const f = await jobFixture(pool, identity, actor);
  const a = await f.jobs.create(actor, f.projectId, ['one', 'two']);
  const j = (await f.jobs.claim(actor, randomUUID()))!;
  const lease = { id: j.id, workerId: j.lease_owner!, token: j.fencing_token };
  await f.jobs.step(actor, lease, 0);
  await new JobRecovery(f.jobs).fail(actor, lease, 'unknown_external');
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
    const center = page.getByRole('region', { name: 'Центр заданий' });
    await expect(center.getByRole('heading', { name: 'Требуется сверка' })).toBeVisible();
    await expect(center.getByText('Частичный результат сохранён')).toBeVisible();
    await center.getByRole('button', { name: 'Открыть задание' }).click();
    await expect(center.getByLabel('Детали задания')).toContainText(a.id);
    await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/cancel') && r.status() === 200),
      center.getByRole('button', { name: 'Отменить', exact: true }).click(),
    ]);
    await new JobRecovery(f.jobs).settleCancel(actor, j.id);
    await expect(center.getByRole('heading', { name: 'Отменено' })).toBeVisible();
    await page.reload();
    await expect(center.getByRole('heading', { name: 'Отменено' })).toBeVisible();
    await context.addCookies([
      {
        name: '__Host-vega_session',
        value: otherCookie.split('=')[1]!,
        url: base,
        secure: true,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    assert.equal((await context.request.get(base + '/v1/jobs/' + j.id)).status(), 403);
  } finally {
    await context.close();
    await browser.close();
  }
}
