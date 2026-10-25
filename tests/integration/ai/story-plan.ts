import assert from 'node:assert/strict';
import {
  AiService,
  StoryPlans,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { aiFixture } from './fixture.js';
export async function verifyStoryPlans(pool: Pool, identity: IdentityService, actor: Actor) {
  const { works, project } = await aiFixture(pool, identity, actor),
    ai = new AiService(works),
    plans = new StoryPlans(ai);
  await ai.configure(actor, ['story.plan-fake-1']);
  for (const seed of [
    {},
    { synopsis: 'A keeper discovers a signal.' },
    { world: 'A distant moon.' },
  ]) {
    const plan = await plans.create(actor, project.id, { seed });
    assert.equal(plan.reviewRequired, false);
    assert.equal(plan.document.expectedSceneSet.length, 3);
    assert.ok(plan.document.assumptions.length > 0);
    assert.equal(
      plan.document.proposedCanon.every((c) => c.status === 'proposed'),
      true,
    );
    assert.deepEqual((await plans.get(actor, project.id, plan.id)).document, plan.document);
    assert.equal(plan.document.chunks[0]!.dependsOn.length, 0);
    assert.deepEqual(plan.document.chunks[1]!.dependsOn, [plan.document.chunks[0]!.sceneId]);
  }
  const strict = await plans.create(actor, project.id, {
    seed: {},
    strictMode: true,
    sceneCount: 2,
    targetWords: 60,
  });
  assert.equal(strict.reviewRequired, true);
  assert.equal((await plans.get(actor, project.id, strict.id)).confirmed_at, null);
  await plans.confirm(actor, project.id, strict.id);
  assert.ok((await plans.get(actor, project.id, strict.id)).confirmed_at);
  const short = await plans.create(actor, project.id, {
    seed: {
      synopsis: 'Уязвимости WordPress, 43% сайтов',
      brief: { locale: 'ar', style: 'Объясняющий' },
    },
  });
  assert.equal(short.document.shortForm?.brief.locale, 'ar');
  assert.equal(short.document.shortForm?.research.status, 'not_run');
  assert.deepEqual(short.document.proposedCanon, []);
  assert.deepEqual((await plans.get(actor, project.id, short.id)).document, short.document);
  assert.equal(short.document.chunks[0]!.heading, short.document.shortForm!.beats[0]!.heading);
  await assert.rejects(
    plans.create(actor, project.id, { seed: {}, sceneCount: 0 }),
    /PLAN_INVALID/,
  );
  const canon = await works.projects.run(actor, (c) =>
    c.query('SELECT count(*)::int AS n FROM canon_fact_versions WHERE project_id=$1', [project.id]),
  );
  assert.equal(canon.rows[0].n, 0);
}
