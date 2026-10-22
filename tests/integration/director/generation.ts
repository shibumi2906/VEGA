import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  DirectorGeneration,
  AiService,
  StoryPlans,
  GenerationBatches,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { directorFixture } from './model.js';
import { FakeProvider } from '../../../apps/worker/src/adapters/fake-provider.js';
export async function verifyDirectorGeneration(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
) {
  const f = await directorFixture(pool, identity, actor),
    ai = new AiService(f.works),
    generation = new DirectorGeneration(ai);
  await ai.configure(actor, [
    'director.plan-fake-1',
    'screenplay.scene-fake-1',
    'story.plan-fake-1',
  ]);
  const created = await generation.create(actor, f.scope, f.source.id),
    job = await ai.jobs.claim(actor, randomUUID());
  assert.equal(job!.id, created.id);
  await generation.execute(actor, {
    id: job!.id,
    workerId: job!.lease_owner!,
    token: job!.fencing_token,
  });
  const compare = await generation.compare(actor, created.id);
  assert.equal(compare.stale, false);
  assert.equal(compare.result!.scenes.length, 2);
  assert.ok(compare.result!.scenes.every((s) => s.shots.length || s.skipReason));
  assert.deepEqual(compare.result!.scenes[0]!.shots[0]!.sourceNodeIds, [f.nodes[2]!.id]);
  assert.equal(
    (await f.works.projects.run(actor, (c) => f.works.lockWork(c, f.scope))).approved_revision_id,
    null,
  );
  const accepted = await generation.decide(actor, created.id, 'accepted');
  assert.deepEqual(await generation.decide(actor, created.id, 'accepted'), accepted);
  const old = await generation.create(actor, f.scope, f.source.id),
    j = await ai.jobs.claim(actor, randomUUID());
  await generation.execute(actor, {
    id: j!.id,
    workerId: j!.lease_owner!,
    token: j!.fencing_token,
  });
  await f.works.save(
    actor,
    f.scope,
    f.source.id,
    f.nodes.map((n) => (n.id === f.nodes[2]!.id ? { ...n, text: 'Changed action' } : n)),
  );
  assert.equal((await generation.compare(actor, old.id)).stale, true);
  await assert.rejects(generation.decide(actor, old.id, 'accepted'), /STALE/);
  await generation.decide(actor, old.id, 'rejected');
  await ai.budget.configure(actor, f.project.id, '1000000', 'USD');
  const plan = await new StoryPlans(ai).create(actor, f.project.id, { seed: {}, sceneCount: 2 }),
    quote = await ai.budget.quote(
      actor,
      f.project.id,
      'screenplay.scene-fake-1',
      'screenplay.scene',
      200,
      2,
    ),
    batches = new GenerationBatches(ai),
    batch = await batches.start(actor, f.project.id, {
      key: quote.id,
      planId: plan.id,
      quoteId: quote.id,
      formats: ['screenplay', 'director'],
    });
  const screenplay = await ai.jobs.claim(actor, randomUUID());
  await ai.execute(
    actor,
    { id: screenplay!.id, workerId: screenplay!.lease_owner!, token: screenplay!.fencing_token },
    new FakeProvider(),
  );
  await Promise.all([
    batches.advance(actor, screenplay!.id),
    batches.advance(actor, screenplay!.id),
  ]);
  const partial = await batches.get(actor, f.project.id, batch.id);
  assert.equal(partial.jobs.length, 2);
  assert.equal(partial.jobs[1]!.id, batch.jobs[1]!.id);
  assert.equal(partial.partialSuccess, true);
  const child = await ai.jobs.claim(actor, randomUUID());
  assert.equal(child!.kind, 'director.generate');
  await generation.execute(actor, {
    id: child!.id,
    workerId: child!.lease_owner!,
    token: child!.fencing_token,
  });
  assert.equal((await batches.get(actor, f.project.id, batch.id)).partialSuccess, false);
  assert.equal((await ai.get(actor, screenplay!.id)).decision, 'pending');
  const secondQuote = await ai.budget.quote(
      actor,
      f.project.id,
      'screenplay.scene-fake-1',
      'screenplay.scene',
      200,
      2,
    ),
    secondBatch = await batches.start(actor, f.project.id, {
      key: secondQuote.id,
      planId: plan.id,
      quoteId: secondQuote.id,
      formats: ['screenplay', 'director'],
    });
  const s = await ai.jobs.claim(actor, randomUUID());
  await ai.execute(
    actor,
    { id: s!.id, workerId: s!.lease_owner!, token: s!.fencing_token },
    new FakeProvider(),
  );
  await batches.advance(actor, s!.id);
  const denied = await ai.jobs.claim(actor, randomUUID());
  await ai.configure(actor, ['story.plan-fake-1', 'screenplay.scene-fake-1']);
  await assert.rejects(
    generation.execute(actor, {
      id: denied!.id,
      workerId: denied!.lease_owner!,
      token: denied!.fencing_token,
    }),
    /POLICY_DENIED/,
  );
  const failure = await batches.get(actor, f.project.id, secondBatch.id);
  assert.equal(failure.partialSuccess, true);
  assert.equal(failure.jobs[0]!.state, 'completed');
  assert.equal(failure.jobs[1]!.state, 'failed');
}
