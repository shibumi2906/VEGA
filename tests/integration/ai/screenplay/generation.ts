import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import {
  AiService,
  ScreenplayGeneration,
  StoryPlans,
  validateCompleteness,
  type AiProvider,
  type ProviderInput,
  type Actor,
  type IdentityService,
} from '../../../../packages/application/dist/index.js';
import type { Pool } from '../../../../packages/persistence/src/index.js';
import { FakeProvider } from '../../../../apps/worker/src/adapters/fake-provider.js';
import { aiFixture } from '../fixture.js';
export async function verifyScreenplayGeneration(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
) {
  const { works, project } = await aiFixture(pool, identity, actor),
    ai = new AiService(works),
    generation = new ScreenplayGeneration(ai),
    plans = new StoryPlans(ai);
  await ai.configure(actor, ['story.plan-fake-1', 'screenplay.scene-fake-1']);
  await ai.budget.configure(actor, project.id, '10000000', 'USD');
  const plan = await plans.create(actor, project.id, { seed: {}, sceneCount: 3, targetWords: 40 });
  assert.equal((await plans.get(actor, project.id, plan.id)).confirmed_at, null);
  const quote = await ai.budget.quote(
    actor,
    project.id,
    'screenplay.scene-fake-1',
    'screenplay.scene',
    500,
    3,
  );
  const job = await generation.start(actor, project.id, plan.id, quote.id),
    provider = new FakeProvider();
  const claimed = await ai.jobs.claim(actor, randomUUID());
  const oldLease = { id: job.id, workerId: claimed!.lease_owner!, token: claimed!.fencing_token };
  await assert.rejects(
    ai.execute(actor, oldLease, provider, 2000, async (step) => {
      if (step === 0) throw new Error('SIMULATED_WORKER_CRASH_AFTER_COMMIT');
    }),
    /SIMULATED_WORKER_CRASH/,
  );
  assert.equal((await ai.get(actor, job.id)).result_nodes, null);
  assert.equal(provider.calls.length, 1);
  await works.projects.run(actor, (c) =>
    c.query("UPDATE jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1", [
      job.id,
    ]),
  );
  const restarted = new AiService(works),
    next = await restarted.jobs.claim(actor, randomUUID());
  assert.equal(next!.id, job.id);
  assert.notEqual(next!.fencing_token, oldLease.token);
  await assert.rejects(ai.execute(actor, oldLease, provider), /STALE_JOB_LEASE/);
  await restarted.execute(
    actor,
    { id: job.id, workerId: next!.lease_owner!, token: next!.fencing_token },
    provider,
  );
  const complete = await restarted.get(actor, job.id);
  assert.equal(complete.job.state, 'completed');
  assert.equal(provider.calls.length, 3);
  assert.deepEqual(
    provider.calls.map((c) => c.task.sceneId),
    plan.document.expectedSceneSet,
  );
  assert.ok(provider.calls[1]!.content.some((c) => c.text.includes('previousScene')));
  assert.ok(
    complete.request.context.manifest.sources.some(
      (s) => s.kind === 'plan' && s.hash === complete.request.plan!.hash,
    ),
  );
  assert.equal(complete.result_nodes!.filter((n) => n.data.type === 'scene_heading').length, 3);
  assert.equal(
    complete.result_nodes!.filter((n) => n.data.type === 'action' && n.text?.trim()).length,
    3,
  );
  assert.throws(
    () => validateCompleteness(plan.document.expectedSceneSet, [], complete.result_nodes!),
    /INCOMPLETE/,
  );
  const accepted = await restarted.decide(actor, job.id, 'accepted');
  assert.ok(accepted.revisionId);
  const work = (
    await works.projects.run(actor, (c) =>
      c.query('SELECT state,approved_revision_id FROM works WHERE id=$1', [job.scope.workId]),
    )
  ).rows[0];
  assert.equal(work.state, 'working');
  assert.equal(work.approved_revision_id, null);
  // A bad second chunk never exposes a completed screenplay; retry keeps only committed valid scenes.
  const failurePlan = await plans.create(actor, project.id, {
    seed: { synopsis: 'A light in the bay.' },
    sceneCount: 3,
  });
  const failureQuote = await ai.budget.quote(
    actor,
    project.id,
    'screenplay.scene-fake-1',
    'screenplay.scene',
    500,
    3,
  );
  const failed = await generation.start(actor, project.id, failurePlan.id, failureQuote.id),
    bad = new FakeProvider();
  const failOnSecond: AiProvider = {
    id: 'fake',
    generate: async (input: ProviderInput, signal: AbortSignal) => {
      const output = await bad.generate(input, signal);
      return input.task.sceneId === failurePlan.document.expectedSceneSet[1]
        ? { ...output, json: '{}' }
        : output;
    },
  };
  const failureLease = await ai.jobs.claim(actor, randomUUID());
  await ai.execute(
    actor,
    { id: failed.id, workerId: failureLease!.lease_owner!, token: failureLease!.fencing_token },
    failOnSecond,
  );
  assert.equal((await ai.get(actor, failed.id)).result_nodes, null);
  assert.equal((await ai.get(actor, failed.id)).job.state, 'failed');
  assert.equal(bad.calls.length, 3);
  const retryQuote = await ai.budget.quote(
    actor,
    project.id,
    'screenplay.scene-fake-1',
    'screenplay.scene',
    500,
    2,
  );
  const retry = await generation.retry(actor, failed.id, retryQuote.id);
  assert.equal(retry.preservedScenes, 1);
  assert.equal(retry.remainingScenes, 2);
  const retryProvider = new FakeProvider(),
    retryLease = await ai.jobs.claim(actor, randomUUID());
  await ai.execute(
    actor,
    { id: retry.id, workerId: retryLease!.lease_owner!, token: retryLease!.fencing_token },
    retryProvider,
  );
  assert.equal(retryProvider.calls.length, 2);
  assert.equal(retryProvider.calls[0]!.task.sceneId, failurePlan.document.expectedSceneSet[1]);
  assert.equal((await ai.get(actor, retry.id)).job.state, 'completed');
  const strict = await plans.create(actor, project.id, {
    seed: {},
    sceneCount: 2,
    strictMode: true,
  });
  const strictQuote = await ai.budget.quote(
    actor,
    project.id,
    'screenplay.scene-fake-1',
    'screenplay.scene',
    500,
    2,
  );
  await assert.rejects(
    generation.start(actor, project.id, strict.id, strictQuote.id),
    /STRICT_PLAN_CONFIRM/,
  );
  await plans.confirm(actor, project.id, strict.id);
  const strictJob = await generation.start(actor, project.id, strict.id, strictQuote.id),
    strictLease = await ai.jobs.claim(actor, randomUUID());
  await ai.execute(
    actor,
    { id: strictJob.id, workerId: strictLease!.lease_owner!, token: strictLease!.fencing_token },
    new FakeProvider(),
  );
  await mkdir('artifacts/stage-80', { recursive: true });
  await writeFile(
    'artifacts/stage-80/result.json',
    JSON.stringify(
      {
        expectedScenes: plan.document.expectedSceneSet,
        completedScenes: complete
          .result_nodes!.filter((n) => n.data.type === 'scene_heading')
          .map((n) => n.id),
        calls: provider.calls.length,
        crashAfterScene: 1,
        resumedAtScene: 2,
        retryPreserved: retry.preservedScenes,
        retryCalls: retryProvider.calls.length,
        manifest: complete.request.context.manifest,
        job: complete.job.result,
      },
      null,
      2,
    ),
  );
}
