import { randomUUID } from 'node:crypto';
import { FakeProvider } from '../../../apps/worker/src/adapters/fake-provider.js';
import { readFileSync } from 'node:fs';
import { generationBatchSchema } from '../../../packages/domain/dist/index.js';
import assert from 'node:assert/strict';
import {
  AiService,
  StoryPlans,
  GenerationBatches,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { aiFixture } from './fixture.js';
export async function verifyBatches(pool: Pool, identity: IdentityService, actor: Actor) {
  assert.deepEqual(
    JSON.parse(readFileSync('docs/contracts/schemas/ai/batch.schema.json', 'utf8')),
    generationBatchSchema,
  );
  const { works, project } = await aiFixture(pool, identity, actor),
    ai = new AiService(works),
    batches = new GenerationBatches(ai);
  await ai.configure(actor, ['story.plan-fake-1', 'screenplay.scene-fake-1']);
  await ai.budget.configure(actor, project.id, '1000000', 'USD');
  const plan = await new StoryPlans(ai).create(actor, project.id, { seed: {}, sceneCount: 2 });
  const quote = await ai.budget.quote(
    actor,
    project.id,
    'screenplay.scene-fake-1',
    'screenplay.scene',
    200,
    2,
  );
  const input = { key: quote.id, planId: plan.id, quoteId: quote.id, formats: ['screenplay'] };
  const [a, b] = await Promise.all([
    batches.start(actor, project.id, input),
    batches.start(actor, project.id, input),
  ]);
  assert.equal(a.id, b.id);
  assert.deepEqual(a.jobs, b.jobs);
  assert.equal(a.jobs[0]!.state, 'queued');
  await assert.rejects(
    async () => batches.start(actor, project.id, { ...input, formats: ['video'] }),
    /UNAVAILABLE/,
  );
  const count = await works.projects.run(actor, (c) =>
    c.query('SELECT count(*)::int n FROM ai_reservations WHERE project_id=$1', [project.id]),
  );
  assert.equal(count.rows[0].n, 1);
  const claimed = await ai.jobs.claim(actor, randomUUID());
  assert.equal(claimed!.id, a.jobs[0]!.id);
  await ai.execute(
    actor,
    { id: claimed!.id, workerId: claimed!.lease_owner!, token: claimed!.fencing_token },
    new FakeProvider(),
  );
}
