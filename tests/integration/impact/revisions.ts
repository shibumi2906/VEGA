import assert from 'node:assert/strict';
import {
  ImpactAnalysis,
  Events,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { handleImpact } from '../../../apps/worker/src/handlers/impact.handler.js';
import { refKey } from '../../../packages/domain/dist/index.js';
import type { Pool, RevisionEvent } from '../../../packages/persistence/src/index.js';
import { mappingFixture } from '../adaptations/mapping.js';
export async function verifyImpact(pool: Pool, identity: IdentityService, actor: Actor) {
  const f = await mappingFixture(pool, identity, actor),
    impact = new ImpactAnalysis(f.mappings),
    events = new Events(pool),
    target = await f.works.head(actor, f.targetScope),
    original = await f.works.revision(actor, f.targetScope, target.head!);
  await f.works.lifecycle(actor, f.targetScope, {
    to: 'editing',
    expectedVersion: 1,
    revisionId: original.id,
    hash: original.hash,
    reason: 'Review',
  });
  await f.works.lifecycle(actor, f.targetScope, {
    to: 'approved',
    expectedVersion: 2,
    revisionId: original.id,
    hash: original.hash,
    reason: 'Human approved',
  });
  const changed = await f.works.save(
      actor,
      f.scope,
      f.source.id,
      f.nodes.map((n) =>
        n.id === f.nodes[2]!.id ? { ...n, text: 'The keeper changes the signal.' } : n,
      ),
    ),
    event = (await events.pending(actor)).find(
      (e) => e.type === 'works.revision.created' && e.aggregate_id === changed.id,
    ) as RevisionEvent;
  assert.ok(event, 'ordinary Works.save emits durable RevisionCreated');
  await assert.rejects(
    handleImpact(impact, actor, { ...event, payload: { ...event.payload, hash: '0'.repeat(64) } }),
    /EVENT_INVALID/,
  );
  const [a, b] = await Promise.all([
    handleImpact(impact, actor, event),
    handleImpact(impact, actor, event),
  ]);
  assert.deepEqual(new Set([a.outcome, b.outcome]), new Set(['applied', 'duplicate']));
  const report = await impact.get(actor, f.project.id, a.id!);
  assert.deepEqual(report.changedSources.map(refKey), [refKey(f.refs[0]!)]);
  assert.equal(report.consumers.length, 2);
  assert.ok(report.consumers.some((c) => refKey(c.ref) === refKey(f.chapterRef) && c.depth === 1));
  assert.ok(report.consumers.some((c) => refKey(c.ref) === refKey(f.panelRef) && c.depth === 2));
  assert.ok(!report.consumers.some((c) => refKey(c.ref) === refKey(f.unrelatedRef)));
  const counts = await f.works.projects.run(actor, (c) =>
    c.query(
      'SELECT (SELECT count(*)::int FROM impact_reports WHERE event_id=$1) reports,(SELECT count(*)::int FROM impact_stale_markers WHERE report_id=$2) markers',
      [event.id, report.id],
    ),
  );
  assert.deepEqual(counts.rows[0], { reports: 1, markers: 2 });
  const approved = await f.works.projects.run(actor, (c) => f.works.lockWork(c, f.targetScope));
  assert.equal(approved.approved_revision_id, original.id);
  assert.equal(approved.approved_hash, original.hash);
  assert.equal((await f.works.revision(actor, f.targetScope, original.id)).hash, original.hash);
  // A new revision changing only an unrelated scene adds no extra consumer through that scene.
  const unchangedEvent = (await events.pending(actor)).find(
    (e) => e.type === 'works.revision.created' && e.aggregate_id === f.source.id,
  )!;
  const empty = await impact.consume(actor, unchangedEvent);
  assert.equal((await impact.get(actor, f.project.id, empty.id!)).consumers.length, 0);
  const independent = await f.works.save(
    actor,
    f.scope,
    changed.id,
    f.nodes.map((n) => (n.id === f.scene2 ? { ...n, text: 'Only unrelated scene changes' } : n)),
  );
  const independentEvent = (await events.pending(actor)).find(
    (e) => e.type === 'works.revision.created' && e.aggregate_id === independent.id,
  )!;
  const independentReport = await handleImpact(impact, actor, independentEvent);
  assert.equal((await impact.get(actor, f.project.id, independentReport.id!)).consumers.length, 0);
  assert.equal((await impact.list(actor, f.project.id)).items.length, 3);
  await assert.rejects(
    f.works.projects.run(actor, (c) =>
      c.query('UPDATE impact_reports SET report=$2 WHERE id=$1', [report.id, '{}']),
    ),
    /permission denied|immutable/,
  );
}
