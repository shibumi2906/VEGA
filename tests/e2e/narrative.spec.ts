import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import {
  AiService,
  Narratives,
  NarrativeProposals,
  type Actor,
  type IdentityService,
} from '../../packages/application/dist/index.js';
import { narrativeTemplate } from '../../packages/domain/dist/index.js';
import type { Pool } from '../../packages/persistence/src/index.js';
import { aiFixture } from '../integration/ai/fixture.js';
export async function verifyNarrativeEditor(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  base: string,
  cookie: string,
) {
  const f = await aiFixture(pool, identity, actor),
    service = new Narratives(f.works.projects),
    ai = new AiService(f.works),
    proposals = new NarrativeProposals(service, ai),
    d = narrativeTemplate(randomUUID);
  await ai.configure(actor, ['narrative.branch-fake-1']);
  await ai.budget.configure(actor, f.project.id, '100000', 'USD');
  const first = await service.save(actor, f.project.id, { document: d, expectedVersion: 0 });
  await service.approve(actor, f.project.id, first.id, first.hash);
  const quote = await ai.budget.quote(
      actor,
      f.project.id,
      'narrative.branch-fake-1',
      'narrative.branch',
      1,
    ),
    input = {
      sourceId: first.id,
      nodeId: d.entry,
      brief: 'An original alternate ending',
      quoteId: quote.id,
    },
    proposal = await proposals.create(actor, f.project.id, input);
  assert.equal((await proposals.create(actor, f.project.id, input)).id, proposal.id);
  assert.equal((await proposals.get(actor, f.project.id, proposal.id)).result.nodes.length, 3);
  assert.deepEqual((await service.get(actor, f.project.id, first.id)).document, d);
  const accepted = await proposals.accept(actor, f.project.id, proposal.id, 1);
  assert.equal(accepted.approved, false);
  assert.equal(accepted.version, 2);
  assert.deepEqual((await service.get(actor, f.project.id, first.id)).document, d);
  await assert.rejects(proposals.accept(actor, f.project.id, proposal.id, 1), /DECIDED/);
  assert.equal((await ai.budget.view(actor, f.project.id)).account.reserved_micros, '0');
  const staleQuote = await ai.budget.quote(
      actor,
      f.project.id,
      'narrative.branch-fake-1',
      'narrative.branch',
      1,
    ),
    stale = await proposals.create(actor, f.project.id, { ...input, quoteId: staleQuote.id });
  await assert.rejects(proposals.accept(actor, f.project.id, stale.id, 1), /VERSION_CONFLICT/);
  await proposals.reject(actor, f.project.id, stale.id);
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
    await page.goto(base + '/?project=' + f.project.id + '&section=interactive');
    const section = page.getByRole('region', { name: 'Редактор веток', exact: true });
    await section
      .getByLabel('Версия ветвящегося сценария', { exact: true })
      .selectOption(accepted.id);
    await section.getByLabel('Variable visited type', { exact: true }).selectOption('integer');
    await section.getByRole('button', { name: 'Проверить граф', exact: true }).click();
    await expect(
      section.getByLabel('Проблемы ветвящегося сценария', { exact: true }),
    ).toContainText('GRAPH_SCHEMA_INVALID');
    await section.getByLabel('Effect 1.1 value', { exact: true }).fill('1');
    await section.getByLabel('Edge 1 from', { exact: true }).selectOption(d.nodes[1]!.id);
    await section.getByRole('button', { name: 'Проверить граф', exact: true }).click();
    await expect(
      section.getByLabel('Проблемы ветвящегося сценария', { exact: true }),
    ).toContainText('ENDING_HAS_EDGES');
    await section.getByLabel('Edge 1 from', { exact: true }).selectOption(d.entry);
    await section
      .getByLabel('Edge 1 condition literal value', { exact: true })
      .selectOption('false');
    await section.getByRole('button', { name: 'Проверить граф', exact: true }).click();
    await expect(
      section.getByLabel('Проблемы ветвящегося сценария', { exact: true }),
    ).toContainText('CONDITIONALLY_UNREACHABLE');
    await section
      .getByLabel('Edge 1 condition literal value', { exact: true })
      .selectOption('true');
    await section.getByRole('button', { name: 'Проверить граф', exact: true }).click();
    await expect(
      section.getByLabel('Проблемы ветвящегося сценария', { exact: true }),
    ).toContainText('"issues": []');
    const node = section.getByRole('button', { name: 'Graph node Entry', exact: true });
    await node.focus();
    await page.keyboard.press('Enter');
    await expect(node).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Tab');
    assert.ok(
      await section
        .getByRole('button', { name: 'Graph node Ending', exact: true })
        .evaluate((e) => e === document.activeElement),
    );
    await section.getByRole('button', { name: 'Сохранить граф', exact: true }).click();
    await expect(
      section.getByRole('status', { name: 'Состояние ветвящегося сценария' }),
    ).toHaveText('Сохранена версия сценария 3');
    const uiQuote = await ai.budget.quote(
      actor,
      f.project.id,
      'narrative.branch-fake-1',
      'narrative.branch',
      1,
    );
    await section.getByLabel('Задание для ветки', { exact: true }).fill('Original UI branch');
    await section.getByLabel('ID оценки ветки', { exact: true }).fill(uiQuote.id);
    await section.getByRole('button', { name: 'Предложить ветку', exact: true }).click();
    await expect(
      section.getByRole('status', { name: 'Состояние ветвящегося сценария' }),
    ).toHaveText('Проверочное предложение создано');
    await section.getByRole('button', { name: 'Принять ветку', exact: true }).click();
    await expect(
      section.getByRole('status', { name: 'Состояние ветвящегося сценария' }),
    ).toHaveText('Предложение принято в рабочую версию');
    await mkdir('artifacts/stage120', { recursive: true });
    await section.screenshot({ path: 'artifacts/stage120/editor.png' });
    await page.reload();
    await section
      .getByLabel('Версия ветвящегося сценария', { exact: true })
      .selectOption({ label: 'Branching story v4' });
    await expect(section.getByLabel('Variable visited type', { exact: true })).toHaveValue(
      'integer',
    );
    const original = await context.request.get(
      base + '/v1/projects/' + f.project.id + '/narratives/' + first.id,
    );
    assert.equal((await original.json()).approved, true);
    assert.equal((await service.get(actor, f.project.id, first.id)).document.nodes.length, 2);
  } finally {
    await browser.close();
  }
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'ai.run','deny',$4,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id],
    ),
  );
  await assert.rejects(proposals.create(actor, f.project.id, input), /ACCESS_DENIED/);
  await writeFile(
    'artifacts/stage120/approved.json',
    JSON.stringify((await service.get(actor, f.project.id, first.id)).document, null, 2),
  );
}
