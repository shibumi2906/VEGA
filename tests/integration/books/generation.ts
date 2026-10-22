import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  BookGeneration,
  AiService,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { adaptationFixture } from '../adaptations/profiles.js';
import { FakeProvider } from '../../../apps/worker/src/adapters/fake-provider.js';
export async function verifyBookGeneration(pool: Pool, identity: IdentityService, actor: Actor) {
  const f = await adaptationFixture(pool, identity, actor),
    ai = new AiService(f.works),
    service = new BookGeneration(ai);
  await ai.configure(actor, ['book.chapter-fake-1']);
  await ai.budget.configure(actor, f.project.id, '1000000', 'USD');
  const plan = await service.plan(actor, f.project.id, f.profileId),
    q = await ai.budget.quote(
      actor,
      f.project.id,
      'book.chapter-fake-1',
      'book.chapter',
      400,
      plan.chapters.length,
    );
  const start = await service.start(actor, f.project.id, {
    profileId: f.profileId,
    planHash: plan.hash,
    quoteId: q.id,
    style: {
      language: 'en',
      style: 'Literary',
      pov: 'first',
      tense: 'past',
      font: 'DroidSansMono',
      fontSize: 12,
    },
  });
  async function execute(id: string) {
    const job = await ai.jobs.claim(actor, randomUUID());
    assert.equal(job!.id, id);
    return ai.execute(
      actor,
      { id, workerId: job!.lease_owner!, token: job!.fencing_token },
      new FakeProvider(),
    );
  }
  assert.equal((await execute(start.id)).state, 'completed');
  const result = await ai.get(actor, start.id);
  assert.ok(result.result_nodes!.some((n) => n.text?.includes('I watched')));
  const accepted = await ai.decide(actor, start.id, 'accepted');
  const mapping = (
    await f.works.projects.run(actor, (c) =>
      c.query(
        'SELECT entries FROM adaptation_mappings WHERE organization_id=$1 AND project_id=$2 AND adaptation_id=$3 ORDER BY version DESC LIMIT 1',
        [actor.organizationId, f.project.id, f.adaptationId],
      ),
    )
  ).rows[0].entries as { sources: { kind: string }[]; consumers: { revisionId: string }[] }[];
  assert.ok(mapping.every((e) => e.consumers.every((r) => r.revisionId === accepted.revisionId)));
  assert.ok(mapping.every((e) => e.sources.some((r) => r.kind === 'ai_job')));
  const book = await service.books.get(actor, start.scope),
    chapters = book.nodes
      .filter((n) => n.data.type === 'chapter')
      .sort((a, b) => a.position - b.position);
  assert.equal(chapters.length, f.refs.length);
  assert.deepEqual(chapters[0]!.data.sources, [f.refs[0]]);
  const quote = await ai.budget.quote(
    actor,
    f.project.id,
    'book.chapter-fake-1',
    'book.chapter',
    400,
    1,
  );
  const regen = await service.regenerate(actor, start.scope, {
    revisionId: accepted.revisionId!,
    chapterId: chapters[0]!.id,
    quoteId: quote.id,
  });
  await execute(regen.id);
  const proposal = await ai.get(actor, regen.id);
  const other = book.nodes.filter((n) => n.parentId === chapters[1]!.id);
  assert.deepEqual(
    proposal.result_nodes!.filter((n) => n.parentId === chapters[1]!.id),
    other,
  );
  const report = await service.check(actor, start.scope, book.id, [
    { preferred: 'beacon', forbidden: 'signal' },
  ]);
  assert.ok(report.issues.some((i) => i.code === 'TERMINOLOGY'));
  assert.ok(report.issues.some((i) => i.code === 'CONTINUITY_REVIEW_REQUIRED'));
  await f.works.save(
    actor,
    f.scope,
    f.source.id,
    f.nodes.map((n) => (n.id === f.nodes[2]!.id ? { ...n, text: 'Changed source' } : n)),
  );
  assert.equal((await ai.compare(actor, regen.id)).stale, true);
  await assert.rejects(ai.decide(actor, regen.id, 'accepted'), /STALE/);
  assert.equal((await service.books.get(actor, start.scope)).id, book.id);
}
