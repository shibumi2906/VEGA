import { FakeProvider } from '../../../apps/worker/src/adapters/fake-provider.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  AdaptationMappings,
  AiService,
  Canon,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { refKey, type VersionRef, type MappingEntry } from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { adaptationFixture } from './profiles.js';
export async function mappingFixture(pool: Pool, identity: IdentityService, actor: Actor) {
  const f = await adaptationFixture(pool, identity, actor),
    mappings = new AdaptationMappings(f.adaptations),
    ai = new AiService(f.works),
    canon = new Canon(f.works.projects);
  await ai.configure(actor, ['text.rewrite-fake-1']);
  await ai.budget.configure(actor, f.project.id, '1000000', 'USD');
  const quote = await ai.budget.quote(
      actor,
      f.project.id,
      'text.rewrite-fake-1',
      'text.rewrite',
      200,
    ),
    job = await ai.create(actor, f.scope, {
      revisionId: f.source.id,
      quoteId: quote.id,
      nodeId: f.nodes[2]!.id,
    });
  const claimed = await ai.jobs.claim(actor, randomUUID());
  assert.equal(claimed!.id, job.id);
  await ai.execute(
    actor,
    { id: claimed!.id, workerId: claimed!.lease_owner!, token: claimed!.fencing_token },
    new FakeProvider(),
  );
  const branch = await canon.branch(actor, f.project.id, 'Canon'),
    entity = await canon.entity(actor, f.project.id, {
      branchId: branch.id,
      kind: 'character',
      label: 'Keeper',
    }),
    fact = await canon.fact(actor, f.project.id, {
      branchId: branch.id,
      subjectVersionId: entity.versionId,
      predicate: 'role',
      value: { type: 'string', value: 'keeper' },
      time: { calendar: 'story', unit: 'year', from: 1, to: null },
      sources: [{ kind: 'user', id: actor.userId }],
    });
  const targetScope = await f.works.projects.run(actor, (c) =>
      f.works.repository.create(c, actor.organizationId, f.project.id, 'Adaptation chapters'),
    ),
    root = randomUUID(),
    chapter = randomUUID(),
    panel = randomUUID(),
    unrelated = randomUUID();
  const revision = await f.works.save(actor, targetScope, null, [
    { id: root, parentId: null, kind: 'root', position: 0, data: {} },
    {
      id: chapter,
      parentId: root,
      kind: 'scene',
      position: 0,
      data: { adaptationKind: 'chapter' },
      text: 'Chapter 1',
    },
    {
      id: panel,
      parentId: chapter,
      kind: 'shot',
      position: 0,
      data: { adaptationKind: 'panel' },
      text: 'Panel 1',
    },
    {
      id: unrelated,
      parentId: root,
      kind: 'scene',
      position: 1,
      data: { adaptationKind: 'chapter' },
      text: 'Independent chapter',
    },
  ]);
  const target = (nodeId: string): VersionRef => ({
    kind: 'revision',
    projectId: f.project.id,
    workId: targetScope.workId,
    branchId: targetScope.branchId,
    revisionId: revision.id,
    nodeId,
  });
  const chapterRef = target(chapter),
    panelRef = target(panel),
    unrelatedRef = target(unrelated),
    factRef: VersionRef = { kind: 'canon', projectId: f.project.id, versionId: fact.versionId },
    jobRef: VersionRef = { kind: 'ai_job', projectId: f.project.id, jobId: job.id };
  const entries: MappingEntry[] = [
    {
      id: randomUUID(),
      type: 'adapts',
      description: 'Merge scene/fact/generation provenance into chapter',
      sources: [f.refs[0]!, factRef, jobRef],
      consumers: [chapterRef],
    },
    {
      id: randomUUID(),
      type: 'visualizes',
      description: 'Chapter to panel',
      sources: [chapterRef],
      consumers: [panelRef],
    },
    {
      id: randomUUID(),
      type: 'cites',
      description: 'Cycle bounded',
      sources: [panelRef],
      consumers: [chapterRef],
    },
  ];
  const map = await mappings.save(actor, f.project.id, f.profileId, entries, 0);
  return {
    ...f,
    mappings,
    map,
    entries,
    chapterRef,
    panelRef,
    unrelatedRef,
    factRef,
    jobRef,
    targetScope,
  };
}
export async function verifyMappings(pool: Pool, identity: IdentityService, actor: Actor) {
  const f = await mappingFixture(pool, identity, actor),
    graph = await f.mappings.graph(actor, f.project.id, [f.refs[0]!]);
  assert.equal(graph.consumers.length, 2);
  assert.ok(graph.consumers.some((c) => refKey(c.ref) === refKey(f.panelRef) && c.depth === 2));
  assert.ok(!graph.consumers.some((c) => refKey(c.ref) === refKey(f.unrelatedRef)));
  const incoming = await f.mappings.graph(actor, f.project.id, [f.chapterRef], false, true);
  assert.ok(incoming.consumers.some((c) => refKey(c.ref) === refKey(f.factRef)));
  assert.ok(incoming.consumers.some((c) => refKey(c.ref) === refKey(f.jobRef)));
  const moved = f.nodes.map((n) => (n.id === f.nodes[2]!.id ? { ...n, parentId: f.scene2 } : n));
  await f.works.save(actor, f.scope, f.source.id, moved);
  assert.deepEqual((await f.mappings.get(actor, f.project.id, f.map.id)).entries, f.entries);
  const next = await f.mappings.save(actor, f.project.id, f.profileId, f.entries, 1);
  assert.equal(next.version, 2);
  assert.equal((await f.mappings.get(actor, f.project.id, f.map.id)).version, 1);
  const invalid = structuredClone(f.entries);
  invalid[0]!.consumers[0]!.projectId = randomUUID();
  await assert.rejects(
    f.mappings.save(actor, f.project.id, f.profileId, invalid, 2),
    /PROJECT_INVALID/,
  );
  await f.works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,work_id,created_by) VALUES($1,$2,'user',$3,'works.read','deny',$4,$5,$3)",
      [randomUUID(), actor.organizationId, actor.userId, f.project.id, f.targetScope.workId],
    ),
  );
  const blocked = await f.mappings.graph(actor, f.project.id, [f.refs[0]!]);
  assert.equal(blocked.consumers.length, 0);
  assert.ok(blocked.invalidLinks.length);
  assert.ok(blocked.invalidLinks.every((i) => i.entryId === 'redacted'));
  await assert.rejects(f.mappings.get(actor, f.project.id, f.map.id), /ACCESS_DENIED/);
}
