import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  AiService,
  Localization,
  TranslationJobs,
  FakeTranslationProvider,
  JobRecovery,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { editionLocales } from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { bookFixture } from '../books/model.js';
export async function verifyTranslationBatch(pool: Pool, identity: IdentityService, actor: Actor) {
  const f = await bookFixture(pool, identity, actor),
    loc = new Localization(f.works),
    ai = new AiService(f.works),
    source = await loc.source(actor, f.scope, f.paragraph, 'en');
  await ai.configure(actor, ['localization.translate-fake-1']);
  await ai.budget.configure(actor, f.project.id, '100000', 'USD');
  const quotes: Record<string, string> = {};
  for (const locale of editionLocales)
    quotes[locale] = (
      await ai.budget.quote(
        actor,
        f.project.id,
        'localization.translate-fake-1',
        'localization.translate',
        1000,
      )
    ).id;
  const fake = new FakeTranslationProvider(),
    jobs = new TranslationJobs(loc, ai, {
      async translate(input) {
        if (input.locale === 'am') throw new Error('SYNTHETIC_ONE_LANGUAGE_FAILURE');
        return fake.translate(input);
      },
    }),
    hints = { context: 'One story, original character.', gender: 'neutral', character: 'Keeper' };
  const batch = await jobs.batch(actor, f.project.id, source.id, 'batch-1', quotes, hints),
    again = await jobs.batch(actor, f.project.id, source.id, 'batch-1', quotes, hints);
  assert.equal(batch.items.length, 19);
  assert.deepEqual(
    again.items.map((i) => i.id),
    batch.items.map((i) => i.id),
  );
  await assert.rejects(
    jobs.batch(actor, f.project.id, source.id, 'batch-1', quotes, { ...hints, gender: 'changed' }),
    /KEY_REUSED/,
  );
  const before = await f.works.projects.run(actor, (c) =>
    c.query('SELECT * FROM ai_budgets WHERE project_id=$1', [f.project.id]),
  );
  assert.equal(before.rows[0].reserved_micros, '38000');
  const results = [];
  for (let n = 0; n < 19; n++) {
    const claim = await ai.jobs.claim(actor, randomUUID());
    assert.ok(claim);
    const lease = { id: claim.id, workerId: claim.lease_owner!, token: claim.fencing_token };
    try {
      const target = await jobs.execute(actor, lease);
      assert.equal(target.state, 'machine');
      results.push(target.locale);
    } catch (e) {
      assert.match(String(e), /SYNTHETIC_ONE_LANGUAGE_FAILURE/);
      await new JobRecovery(ai.jobs).fail(actor, lease, 'schema');
    }
  }
  assert.equal(results.length, 18);
  const doc = await loc.get(actor, f.project.id, source.id);
  assert.equal(doc.approvals.length, 0);
  const after = await f.works.projects.run(actor, (c) =>
    c.query('SELECT * FROM ai_budgets WHERE project_id=$1', [f.project.id]),
  );
  assert.equal(after.rows[0].reserved_micros, '0');
  assert.equal(after.rows[0].spent_micros, '0');
  const failed = batch.items.find((i) => i.locale === 'am')!;
  assert.equal((await ai.jobs.get(actor, failed.id)).state, 'failed');
  // A later independent retry batch can produce the missing edition without changing the prior18.
  const retry = new TranslationJobs(loc, ai),
    quote = await ai.budget.quote(
      actor,
      f.project.id,
      'localization.translate-fake-1',
      'localization.translate',
      1000,
    );
  const created = await retry.enqueue(
      actor,
      f.project.id,
      source.id,
      'batch-repair',
      'am',
      quote.id,
      hints,
    ),
    claim = await ai.jobs.claim(actor, randomUUID());
  assert.equal(claim!.id, created.id);
  await retry.execute(actor, {
    id: created.id,
    workerId: claim!.lease_owner!,
    token: claim!.fencing_token,
  });
  const final = await loc.get(actor, f.project.id, source.id);
  assert.equal(new Set(final.targets.map((t) => t.locale)).size, 19);
  assert.equal(final.approvals.length, 0);
}
