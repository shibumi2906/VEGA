import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  AiBudget,
  moneyMicros,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { aiFixture } from './fixture.js';
export async function verifyAiBudget(pool: Pool, identity: IdentityService, actor: Actor) {
  const { works, project } = await aiFixture(pool, identity, actor),
    budget = new AiBudget(works.projects);
  for (const bad of [1, 1.2, '1.2', '-1', '1e3', null])
    assert.throws(() => moneyMicros(bad, 'USD'), /MONEY_INVALID/);
  assert.throws(() => moneyMicros('1', 'XXX'), /MONEY_INVALID/);
  await budget.configure(actor, project.id, '1000', 'USD');
  const quote = await budget.quote(actor, project.id, 'text.rewrite-fake-1', 'text.rewrite', 100);
  assert.equal(quote.maxMicros, '200');
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, () => budget.reserve(actor, project.id, quote.id)),
  );
  const held = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  assert.equal(held.length, 5);
  assert.equal(results.filter((r) => r.status === 'rejected').length, 5);
  let account = (await budget.view(actor, project.id)).account;
  assert.equal(account.reserved_micros, '1000');
  const usage = randomUUID();
  await budget.finish(actor, held[0]!.id, 'settle', '100', usage);
  await budget.finish(actor, held[0]!.id, 'settle', '100', usage);
  await assert.rejects(
    budget.finish(actor, held[1]!.id, 'settle', '100', usage),
    /USAGE_DUPLICATE/,
  );
  await budget.finish(actor, held[1]!.id, 'unknown');
  await assert.rejects(budget.finish(actor, held[1]!.id, 'release'), /TERMINAL/);
  account = (await budget.view(actor, project.id)).account;
  assert.equal(account.reserved_micros, '800');
  assert.equal(account.spent_micros, '100');
  await budget.finish(actor, held[1]!.id, 'reconcile', '50', randomUUID());
  await budget.finish(actor, held[0]!.id, 'compensate');
  await budget.finish(actor, held[0]!.id, 'compensate');
  for (const r of held.slice(2)) await budget.finish(actor, r.id, 'release');
  account = (await budget.view(actor, project.id)).account;
  assert.equal(account.reserved_micros, '0');
  assert.equal(account.spent_micros, '50');
  await assert.rejects(
    works.projects.run(actor, (c) => c.query('UPDATE ai_money_entries SET micros=0')),
    /permission denied/,
  );
}
