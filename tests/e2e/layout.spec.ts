import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import type { Actor, IdentityService } from '../../packages/application/dist/index.js';
import type { Pool } from '../../packages/persistence/src/index.js';
import type { S3Storage } from '../../packages/platform/src/index.js';
import { layoutFixture } from '../integration/layout/model.js';
export async function verifyLayoutEditor(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  other: Actor,
  storage: S3Storage,
  base: string,
  cookie: string,
) {
  const f = await layoutFixture(pool, identity, actor, storage);
  await f.works.projects.run(actor, async (c) => {
    await c.query(
      'INSERT INTO project_memberships(id,organization_id,project_id,user_id) VALUES($1,$2,$3,$4)',
      [randomUUID(), actor.organizationId, f.project.id, other.userId],
    );
    for (const action of ['works.read', 'works.write'])
      await c.query(
        "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,$4,'allow',$5,$6)",
        [randomUUID(), actor.organizationId, other.userId, action, f.project.id, actor.userId],
      );
  });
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
    const page = await context.newPage();
    await page.goto(base + '/?project=' + f.project.id + '&section=layout');
    const section = page.getByTestId('layout-editor');
    await section.getByLabel('Открыть макет', { exact: true }).selectOption(f.row.id);
    await expect(section.getByLabel('Позиция X, мм', { exact: true })).toHaveValue('10');
    // Editable controls become enabled only after the server grants the lease.
    await expect(section.getByLabel('Позиция X, мм', { exact: true })).toBeEnabled();
    await assert.rejects(f.service.lock(other, f.project.id, f.row.id, 'acquire'), /LOCK_HELD/);
    await section.getByLabel('Позиция X, мм', { exact: true }).fill('12.5');
    await section.getByLabel('Ширина фрейма, мм', { exact: true }).fill('100');
    const object = section.getByRole('button', { name: 'Выбрать фрейм 1', exact: true });
    await object.focus();
    await page.keyboard.press('ArrowRight');
    await expect(section.getByLabel('Позиция X, мм', { exact: true })).toHaveValue('13.5');
    const box = await object.boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + 10, box.y + 10);
    await page.mouse.down();
    await page.mouse.move(box.x + 45, box.y + 25, { steps: 5 });
    await page.mouse.up();
    const dragged = Number(await section.getByLabel('Позиция X, мм', { exact: true }).inputValue());
    assert.equal(dragged % 5, 0);
    await section.getByLabel('Высота фрейма, мм', { exact: true }).fill('140');
    await section.getByRole('button', { name: 'Сохранить макет', exact: true }).click();
    await expect(section.getByRole('status', { name: 'Состояние макета' })).toHaveText(
      'Версия макета сохранена',
    );
    const saved = (await f.service.list(actor, f.project.id)).items[0]!,
      row = await f.service.get(actor, f.project.id, saved.id);
    assert.equal(row.document.spreads[0]!.pages[0]!.frames[0]!.x, dragged);
    assert.equal(row.document.spreads[0]!.pages[0]!.frames[0]!.height, 140);
    await assert.rejects(
      f.service.save(other, f.project.id, {
        document: f.d,
        documentId: row.document_id,
        expectedVersion: 1,
        lockToken: randomUUID(),
      }),
      /VERSION_CONFLICT/,
    );
    await section
      .getByRole('button', { name: 'Сохранить и заблокировать разворот', exact: true })
      .click();
    await expect(section).toContainText('Разворот заблокирован');
    await expect(section.getByLabel('Позиция X, мм', { exact: true })).toBeDisabled();
    await expect(
      section.getByRole('button', { name: 'Разблокировать рабочий разворот', exact: true }),
    ).toBeEnabled();
    await mkdir('artifacts/stage129', { recursive: true });
    await section.screenshot({ path: 'artifacts/stage129/editor.png' });
    const locked = (await f.service.list(actor, f.project.id)).items[0]!;
    const lockedRow = await f.service.get(actor, f.project.id, locked.id);
    await f.service.approveSpread(
      actor,
      f.project.id,
      locked.id,
      lockedRow.document.spreads[0]!.id,
      lockedRow.canonical_hash,
    );
    assert.equal(
      (await f.service.get(actor, f.project.id, locked.id)).document.spreads[0]!.locked,
      true,
    );
    assert.equal((await f.service.get(actor, f.project.id, f.row.id)).canonical_hash, f.row.hash);
  } finally {
    await browser.close();
  }
}
