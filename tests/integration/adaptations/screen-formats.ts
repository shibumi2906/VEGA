import { canonicalJson } from '../../../packages/domain/dist/index.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  AiService,
  ScreenAdaptations,
  screenProfile,
  screenTiming,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { adaptationFixture } from './profiles.js';
import { FakeProvider } from '../../../apps/worker/src/adapters/fake-provider.js';
export async function verifyScreenFormats(pool: Pool, identity: IdentityService, actor: Actor) {
  const f = await adaptationFixture(pool, identity, actor),
    ai = new AiService(f.works),
    service = new ScreenAdaptations(ai);
  await ai.configure(actor, ['screenplay.scene-fake-1']);
  await ai.budget.configure(actor, f.project.id, '1000000', 'USD');
  const signatures = new Set<string>();
  const pending: string[] = [];
  for (const format of ['film', 'series', 'vertical', 'shorts'] as const) {
    const profile = screenProfile(format);
    if (format === 'series') profile.episodes = 2;
    const row = await f.adaptations.create(actor, f.project.id, {
      profile: { ...f.profile, format },
      mandate: f.mandate,
    });
    const plan = await service.plan(actor, f.project.id, row.id, profile);
    signatures.add(plan.nodes.map((n) => n.data.type).join(','));
    const q = await ai.budget.quote(
      actor,
      f.project.id,
      'screenplay.scene-fake-1',
      'screenplay.scene',
      200,
      plan.chunks.length,
    );
    const job = await service.start(actor, f.project.id, {
      profileId: row.id,
      profile,
      quoteId: q.id,
      planHash: plan.hash,
    });
    const claim = await ai.jobs.claim(actor, randomUUID());
    assert.equal(claim!.id, job.id);
    const provider = new FakeProvider();
    assert.equal(
      (
        await ai.execute(
          actor,
          { id: job.id, workerId: claim!.lease_owner!, token: claim!.fencing_token },
          provider,
        )
      ).state,
      'completed',
    );
    const output = await ai.get(actor, job.id);
    assert.equal(output.request.tasks.length, plan.chunks.length);
    assert.deepEqual(output.request.sourceRefs, f.refs);
    assert.ok(provider.calls[0]!.content.some((c) => c.text.includes('The keeper listens.')));
    assert.ok(screenTiming(output.result_nodes!, profile).issues.includes('TIMING_DEVIATION'));
    assert.ok(output.result_nodes!.some((n) => n.data.source));
    assert.ok(
      output.result_nodes!.every(
        (n) =>
          !n.data.source || f.refs.some((r) => canonicalJson(r) === canonicalJson(n.data.source)),
      ),
    );
    assert.equal((await ai.compare(actor, job.id)).stale, false);
    pending.push(job.id);
  }
  assert.equal(signatures.size, 4);
  const accepted = await Promise.all(pending.map((id) => ai.decide(actor, id, 'accepted')));
  assert.ok(accepted.every((r) => r.revisionId));
}
