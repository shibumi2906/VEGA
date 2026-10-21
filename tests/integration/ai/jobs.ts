import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  AiService,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import {
  FakeProvider,
  type FakeBehavior,
} from '../../../apps/worker/src/adapters/fake-provider.js';
import { aiFixture } from './fixture.js';
export async function verifyAiJobs(pool: Pool, identity: IdentityService, actor: Actor) {
  const { works, project } = await aiFixture(pool, identity, actor),
    ai = new AiService(works);
  await ai.configure(actor, ['text.rewrite-fake-1']);
  await ai.budget.configure(actor, project.id, '1000000', 'USD');
  const scope = await works.projects.run(actor, (c) =>
    works.repository.create(c, actor.organizationId, project.id, 'AI rewrite'),
  );
  const root = randomUUID(),
    node = randomUUID();
  const revision = await works.projects.run(actor, (c) =>
    works.repository.snapshot(c, scope, null, [
      { id: root, parentId: null, kind: 'root', position: 0, data: {} },
      {
        id: node,
        parentId: root,
        kind: 'scene',
        position: 0,
        data: { type: 'action' },
        text: 'Original',
      },
    ]),
  );
  for (const behavior of [
    'valid',
    'invalid-json',
    'invalid-schema',
    'invalid-once',
    'timeout',
    'late',
  ] as FakeBehavior[]) {
    const quote = await ai.budget.quote(
      actor,
      project.id,
      'text.rewrite-fake-1',
      'text.rewrite',
      500,
    );
    const job = await ai.create(actor, scope, {
      revisionId: revision.id,
      quoteId: quote.id,
      nodeId: node,
    });
    const claimed = await ai.jobs.claim(actor, randomUUID()),
      provider = new FakeProvider(behavior);
    assert.equal(claimed!.id, job.id);
    const lease = { id: job.id, workerId: claimed!.lease_owner!, token: claimed!.fencing_token };
    const result = await ai.execute(actor, lease, provider, 30);
    const actual = await ai.get(actor, job.id);
    if (behavior === 'timeout' || behavior === 'late') {
      assert.equal(result.state, 'reconciliation_required');
      assert.equal(actual.result_nodes, null);
      const reservation = await works.projects.run(actor, (c) =>
        c.query('SELECT state FROM ai_reservations WHERE id=$1', [actual.reservation_id]),
      );
      assert.equal(reservation.rows[0].state, 'unknown');
      await assert.rejects(ai.execute(actor, lease, provider, 30), /STALE_JOB_LEASE/);
      assert.equal(provider.calls.length, 1);
    } else if (behavior === 'invalid-json' || behavior === 'invalid-schema') {
      assert.equal(actual.job.state, 'failed');
      assert.equal(actual.result_nodes, null);
      assert.equal(provider.calls.length, 2);
    } else {
      assert.equal(actual.job.state, 'completed');
      assert.ok(actual.result_nodes?.find((n) => n.id === node)?.text?.includes('keeper'));
      assert.equal(provider.calls.length, behavior === 'invalid-once' ? 2 : 1);
      await assert.rejects(ai.execute(actor, lease, provider), /STALE_JOB_LEASE/);
    }
    assert.equal(
      (await works.projects.run(actor, (c) => works.read(c, scope, revision.id))).hash,
      revision.hash,
    );
    const state = await works.projects.run(actor, (c) =>
      c.query('SELECT state,approved_revision_id FROM works WHERE id=$1', [scope.workId]),
    );
    assert.equal(state.rows[0].state, 'working');
    assert.equal(state.rows[0].approved_revision_id, null);
  }
  // Crash after dispatch marker: a new fenced attempt must reconcile, never reissue.
  const quote = await ai.budget.quote(
    actor,
    project.id,
    'text.rewrite-fake-1',
    'text.rewrite',
    500,
  );
  const job = await ai.create(actor, scope, {
    revisionId: revision.id,
    quoteId: quote.id,
    nodeId: node,
  });
  const claimed = await ai.jobs.claim(actor, randomUUID());
  await works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO provider_requests(id,organization_id,job_id,step,status,external_id) VALUES($1,$2,$3,0,'sent','crash-marker')",
      [randomUUID(), actor.organizationId, job.id],
    ),
  );
  const provider = new FakeProvider();
  assert.equal(
    (
      await ai.execute(
        actor,
        { id: job.id, workerId: claimed!.lease_owner!, token: claimed!.fencing_token },
        provider,
      )
    ).state,
    'reconciliation_required',
  );
  assert.equal(provider.calls.length, 0);
  await works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,work_id,created_by) VALUES($1,$2,'user',$3,'works.read','deny',$4,$5,$3)",
      [randomUUID(), actor.organizationId, actor.userId, project.id, scope.workId],
    ),
  );
  await assert.rejects(ai.jobs.get(actor, job.id), /ACCESS_DENIED/);
  await assert.rejects(ai.get(actor, job.id), /ACCESS_DENIED/);
  assert.equal((await ai.jobs.list(actor, project.id)).items.length, 0);
  assert.equal((await ai.list(actor, project.id)).items.length, 0);
}
