import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import {
  AiService,
  type Actor,
  type IdentityService,
} from '../../packages/application/dist/index.js';
import type { Pool } from '../../packages/persistence/src/index.js';
import { FakeProvider } from '../../apps/worker/src/adapters/fake-provider.js';
import { aiFixture } from '../integration/ai/fixture.js';
export async function verifyAiProposals(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  base: string,
  cookie: string,
) {
  const { works, project } = await aiFixture(pool, identity, actor),
    ai = new AiService(works);
  await ai.configure(actor, ['text.rewrite-fake-1']);
  await ai.budget.configure(actor, project.id, '1000000', 'USD');
  const scope = await works.projects.run(actor, (c) =>
    works.repository.create(c, actor.organizationId, project.id, 'AI UI corpus'),
  );
  const root = randomUUID(),
    node = randomUUID();
  await works.projects.run(actor, (c) =>
    works.repository.snapshot(c, scope, null, [
      { id: root, parentId: null, kind: 'root', position: 0, data: {} },
      {
        id: node,
        parentId: root,
        kind: 'scene',
        position: 0,
        data: { type: 'action' },
        text: 'Before proposal',
      },
    ]),
  );
  const browser = await chromium.launch({ channel: 'chrome', headless: true }),
    context = await browser.newContext({ ignoreHTTPSErrors: true });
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
    await page.goto(base + '/?project=' + project.id);
    const section = page.getByRole('region', { name: 'AI предложения', exact: true });
    await expect(section.getByRole('heading', { name: 'AI предложения · Fake' })).toBeVisible();
    await section.getByLabel('Произведение').selectOption(scope.workId);
    await section.getByRole('button', { name: 'Рассчитать максимум', exact: true }).click();
    await expect(section.getByRole('region', { name: 'Бюджет AI' })).toContainText(
      'Максимум до запуска: $0.001000',
    );
    let lostResponse = true;
    const launchKeys: string[] = [];
    await page.route(/\/v1\/projects\/[^/]+\/ai\/jobs$/, async (route) => {
      if (route.request().method() !== 'POST') {
        await route.continue();
        return;
      }
      launchKeys.push(route.request().headers()['idempotency-key']!);
      if (lostResponse) {
        lostResponse = false;
        const response = await route.fetch();
        assert.equal(response.status(), 200);
        await route.abort('failed');
      } else await route.continue();
    });
    await section.getByRole('button', { name: 'Запустить за рассчитанный максимум' }).click();
    await expect(section.getByRole('alert')).toBeVisible();
    await section.getByRole('button', { name: 'Запустить за рассчитанный максимум' }).click();
    await expect(section.getByRole('button', { name: 'Сравнить предложение' })).toHaveCount(1);
    assert.equal(launchKeys.length, 2);
    assert.ok(launchKeys[0]);
    assert.equal(launchKeys[0], launchKeys[1]);
    const claimed = await ai.jobs.claim(actor, randomUUID());
    assert.ok(claimed);
    await ai.execute(
      actor,
      { id: claimed.id, workerId: claimed.lease_owner!, token: claimed.fencing_token },
      new FakeProvider(),
    );
    await section.getByRole('button', { name: 'Обновить AI', exact: true }).click();
    await section.getByRole('button', { name: 'Сравнить предложение' }).click();
    const comparison = section.getByRole('region', { name: 'Сравнение AI' });
    await expect(comparison).toContainText('Before proposal');
    await expect(comparison).toContainText('keeper');
    await mkdir('artifacts/stage-78', { recursive: true });
    await section.screenshot({ path: 'artifacts/stage-78/ai-ui.png' });
    await comparison.getByRole('button', { name: 'Принять в рабочую редакцию' }).click();
    await expect(comparison).toHaveCount(0);
    const accepted = await ai.get(actor, claimed.id);
    assert.equal(accepted.decision, 'accepted');
    const replay = await ai.decide(actor, claimed.id, 'accepted');
    assert.equal(replay.revisionId, accepted.accepted_revision_id);
    const quote = await ai.budget.quote(
      actor,
      project.id,
      'text.rewrite-fake-1',
      'text.rewrite',
      500,
    );
    const task = await ai.create(actor, scope, {
      revisionId: accepted.accepted_revision_id!,
      quoteId: quote.id,
      nodeId: node,
    });
    const next = await ai.jobs.claim(actor, randomUUID());
    await ai.execute(
      actor,
      { id: task.id, workerId: next!.lease_owner!, token: next!.fencing_token },
      new FakeProvider(),
    );
    const nodes = (
      await works.projects.run(actor, (c) => works.read(c, scope, accepted.accepted_revision_id!))
    ).nodes;
    nodes.find((n) => n.id === node)!.text = 'Concurrent change';
    await works.projects.run(actor, (c) =>
      works.repository.snapshot(c, scope, accepted.accepted_revision_id!, nodes),
    );
    assert.equal((await ai.compare(actor, task.id)).stale, true);
    await assert.rejects(ai.decide(actor, task.id, 'accepted'), /SOURCE_STALE/);
    await section.getByRole('button', { name: 'Обновить AI', exact: true }).click();
    await expect(section.getByRole('button', { name: 'Сравнить предложение' })).toHaveCount(2);
    await section.getByRole('button', { name: 'Сравнить предложение' }).first().click();
    await expect(comparison).toContainText('Источники изменились');
    await expect(
      comparison.getByRole('button', { name: 'Принять в рабочую редакцию' }),
    ).toBeDisabled();
    await ai.configure(actor, [
      'text.rewrite-fake-1',
      'story.plan-fake-1',
      'screenplay.scene-fake-1',
    ]);
    const planning = page.getByRole('region', { name: 'План генерации', exact: true });
    await planning.getByRole('button', { name: 'Создать план', exact: true }).click();
    const outline = planning.getByRole('region', { name: 'Содержание плана', exact: true });
    await expect(outline.getByRole('listitem')).toHaveCount(3);
    await expect(outline).toContainText('Можно запускать без промежуточного подтверждения');
    await outline.getByRole('button', { name: 'Рассчитать весь сценарий' }).click();
    await expect(outline).toContainText('Максимум до запуска: $0.001080');
    await outline.getByRole('button', { name: 'Запустить полный сценарий' }).click();
    await expect(planning).toContainText('Генерация поставлена в очередь');
    const generated = await ai.jobs.claim(actor, randomUUID());
    assert.ok(generated);
    await ai.execute(
      actor,
      { id: generated.id, workerId: generated.lease_owner!, token: generated.fencing_token },
      new FakeProvider(),
    );
    assert.equal(
      (await ai.get(actor, generated.id)).result_nodes!.filter(
        (n) => n.data.type === 'scene_heading',
      ).length,
      3,
    );
    await comparison.getByRole('button', { name: 'Отклонить предложение' }).click();
    await expect(comparison).toHaveCount(0);
    assert.equal((await ai.get(actor, task.id)).decision, 'rejected');
    await assert.rejects(ai.decide(actor, task.id, 'accepted'), /TERMINAL/);
    await section.getByLabel('Маршрут').selectOption('text.rewrite-fake-2');
    await expect(section).toContainText('Маршрут запрещён политикой компании.');
    await expect(
      section.getByRole('button', { name: 'Рассчитать максимум', exact: true }),
    ).toBeDisabled();
  } finally {
    await browser.close();
  }
}
