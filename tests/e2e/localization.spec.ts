import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import {
  Localization,
  type Actor,
  type IdentityService,
} from '../../packages/application/dist/index.js';
import { localizedTextHash } from '../../packages/domain/dist/index.js';
import type { Pool } from '../../packages/persistence/src/index.js';
import { bookFixture } from '../integration/books/model.js';
export async function verifyLocalizationEditor(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  other: Actor,
  base: string,
  cookie: string,
  otherCookie: string,
  otherCsrf: string,
) {
  const f = await bookFixture(pool, identity, actor),
    loc = new Localization(f.works),
    source = await loc.source(actor, f.scope, f.paragraph, 'en'),
    first = await loc.target(actor, f.project.id, source.id, {
      locale: 'ru',
      text: 'Хранитель выбирает путь.',
      expectedVersion: 0,
    });
  await loc.approve(
    actor,
    f.project.id,
    source.id,
    first.id,
    'text',
    localizedTextHash(first.text),
  );
  await f.works.projects.run(actor, async (c) => {
    await c.query(
      'INSERT INTO project_memberships(id,organization_id,project_id,user_id) VALUES($1,$2,$3,$4)',
      [randomUUID(), actor.organizationId, f.project.id, other.userId],
    );
    for (const action of ['works.read', 'works.write', 'works.approve'])
      await c.query(
        "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,$4,'allow',$5,$6)",
        [randomUUID(), actor.organizationId, other.userId, action, f.project.id, actor.userId],
      );
  });
  await assert.rejects(
    loc.approve(other, f.project.id, source.id, first.id, 'text', localizedTextHash(first.text)),
    /APPROVER_REQUIRED/,
  );
  const current = await f.books.get(actor, f.scope);
  await f.books.save(
    actor,
    f.scope,
    current.id,
    current.nodes.map((n) =>
      n.id === f.paragraph ? { ...n, text: 'A keeper chooses a new path.' } : n,
    ),
  );
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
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
    const denied = await context.request.post(
      base + `/v1/projects/${f.project.id}/localization/sources/${source.id}/approve`,
      {
        headers: { cookie: otherCookie, 'x-csrf-token': otherCsrf, origin: base },
        data: { targetId: first.id, kind: 'text', hash: localizedTextHash(first.text) },
      },
    );
    assert.equal(denied.status(), 403);
    const page = await context.newPage();
    page.on('pageerror', (e) => console.error('UI125', String(e)));
    await page.goto(base + '/?project=' + f.project.id);
    const section = page.getByRole('region', { name: 'Переводы', exact: true });
    await expect(section).toBeVisible();
    await mkdir('artifacts/stage125', { recursive: true });
    await section.screenshot({ path: 'artifacts/stage125/before.png' });
    await writeFile('artifacts/stage125/before.txt', await section.innerText());
    await section.getByLabel('Текстовый узел', { exact: true }).selectOption(f.paragraph);
    await section.getByRole('button', { name: 'Открыть сегмент', exact: true }).click();
    await expect(section).toContainText('Исходник изменён. Старые переводы сохранены.');
    await section.getByLabel('Язык редакции', { exact: true }).selectOption('ru');
    await expect(section.getByLabel('Перевод', { exact: true })).toHaveValue(first.text);
    await expect(
      section.getByRole('button', { name: 'Утвердить текст', exact: true }),
    ).toBeDisabled();
    await expect(section).toContainText('Версия 1 · текст утверждён');
    await section
      .getByRole('button', { name: 'Создать сегмент из текущего исходника', exact: true })
      .click();
    await expect(section).toContainText('Исходник актуален.');
    await section.getByLabel('Перевод', { exact: true }).fill('Страж выбирает новый путь.');
    await section.getByRole('button', { name: 'Сохранить правку перевода', exact: true }).click();
    await expect(section.getByRole('status', { name: 'Состояние перевода' })).toHaveText(
      'Новая версия перевода сохранена',
    );
    await section.getByRole('button', { name: 'Утвердить текст', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(section.getByRole('status', { name: 'Состояние перевода' })).toHaveText(
      'Текст утверждён',
    );
    await expect(section).toContainText('Версия 1 · текст утверждён');
    await mkdir('artifacts/stage125', { recursive: true });
    await section.screenshot({ path: 'artifacts/stage125/editor.png' });
    const old = await loc.get(actor, f.project.id, source.id);
    assert.equal(old.targets[0]!.text, first.text);
    assert.ok(old.approvals.some((a) => a.target_id === first.id));
  } finally {
    await browser.close();
  }
}
