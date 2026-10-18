import { continuityIssues } from '../../../packages/domain/dist/index.js';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  Continuity,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { WorksRepository, type Pool } from '../../../packages/persistence/src/index.js';
import { canonFixture } from './versions.js';
export async function verifyContinuity(pool: Pool, identity: IdentityService, actor: Actor) {
  const corpus = JSON.parse(readFileSync('tests/fixtures/story/cases.json', 'utf8')) as {
    cases: {
      id: string;
      facts?: { from: number; to: number; door_color: string }[];
      character_id?: string;
      uses_in_scene?: string;
      learns_in_scene?: string;
    }[];
  };
  const universe = JSON.parse(readFileSync('tests/fixtures/story/universe.json', 'utf8')) as {
    characters: { id: string; name: string; age: number }[];
    scenes: { id: string }[];
  };
  const conflictCase = corpus.cases.find((c) => c.id === 'continuity.same-branch')!,
    knowledgeCase = corpus.cases.find((c) => c.id === 'knowledge.too-early')!,
    character = universe.characters.find((c) => c.id === knowledgeCase.character_id)!;
  const f = await canonFixture(pool, identity, actor);
  f.entity = await f.canon.entity(actor, f.projectId, {
    branchId: f.branchId,
    entityId: f.entity.id,
    expectedVersion: 1,
    kind: 'character',
    label: character.name,
    data: { corpusId: character.id },
  });
  const service = new Continuity(f.canon),
    time = {
      calendar: 'story',
      unit: 'day' as const,
      from: conflictCase.facts![0]!.from,
      to: conflictCase.facts![0]!.to,
    };
  const appearanceTime = { calendar: 'story', unit: 'year' as const, from: 2020, to: null };
  const factInput = {
    branchId: f.branchId,
    subjectVersionId: f.entity.versionId,
    predicate: 'door_color',
    value: { type: 'string' as const, value: conflictCase.facts![0]!.door_color },
    time,
    sources: [{ kind: 'seed' as const, id: f.seedId }],
  };
  const a = await f.canon.fact(actor, f.projectId, factInput);
  const b = await f.canon.fact(actor, f.projectId, {
    ...factInput,
    value: { type: 'string', value: conflictCase.facts![1]!.door_color },
  });
  const conflict = await service.check(actor, f.projectId, f.branchId);
  const issue = conflict.issues.find((x) => x.type === 'fact_conflict')!;
  assert.ok([issue.left, issue.right].includes(a.versionId));
  assert.ok([issue.left, issue.right].includes(b.versionId));
  assert.equal(issue.sources.length, 2);
  const alt = await f.canon.branch(actor, f.projectId, 'Alternate'),
    altEntity = await f.canon.entity(actor, f.projectId, {
      branchId: alt.id,
      entityId: f.entity.id,
      expectedVersion: 0,
      kind: 'character',
      label: 'Hero',
    });
  await f.canon.fact(actor, f.projectId, {
    ...factInput,
    branchId: alt.id,
    subjectVersionId: altEntity.versionId,
  });
  assert.equal((await service.check(actor, f.projectId, alt.id)).issues.length, 0);
  assert.equal((await service.compare(actor, f.projectId, f.branchId, alt.id)).different, true);
  const repo = new WorksRepository(),
    scope = await f.jobs.projects.run(actor, (c) =>
      repo.create(c, actor.organizationId, f.projectId, 'Story scenes'),
    );
  const root = randomUUID(),
    early = randomUUID(),
    late = randomUUID();
  const rev = await f.jobs.projects.run(actor, (c) =>
    repo.snapshot(c, scope, null, [
      { id: root, parentId: null, kind: 'root', position: 0, data: {} },
      { id: early, parentId: root, kind: 'scene', position: 0, data: {} },
      { id: late, parentId: root, kind: 'scene', position: 1, data: {} },
    ]),
  );
  const used = await service.event(actor, f.projectId, {
    branchId: f.branchId,
    label: 'Uses secret',
    kind: 'event',
    time: {
      ...time,
      from: universe.scenes.findIndex((x) => x.id === knowledgeCase.uses_in_scene) + 1,
      to: null,
    },
    scene: { workId: scope.workId, revisionId: rev.id, nodeId: early },
  });
  const learned = await service.event(actor, f.projectId, {
    branchId: f.branchId,
    label: 'Learns secret',
    kind: 'event',
    time: {
      ...time,
      from: universe.scenes.findIndex((x) => x.id === knowledgeCase.learns_in_scene) + 1,
      to: null,
    },
    scene: { workId: scope.workId, revisionId: rev.id, nodeId: late },
  });
  for (const [kind, eventId] of [
    ['used', used.id],
    ['learned', learned.id],
  ] as const)
    await service.knowledge(actor, f.projectId, {
      branchId: f.branchId,
      characterVersionId: f.entity.versionId,
      factVersionId: a.versionId,
      eventId,
      kind,
    });
  const birth = await service.event(actor, f.projectId, {
    branchId: f.branchId,
    label: 'Birth',
    kind: 'birth',
    entityVersionId: f.entity.versionId,
    time: { ...appearanceTime, from: 2020 - character.age },
  });
  const appearance = await service.event(actor, f.projectId, {
    branchId: f.branchId,
    label: 'Appearance',
    kind: 'appearance',
    entityVersionId: f.entity.versionId,
    expectedAge: character.age,
    time: appearanceTime,
  });
  await service.event(actor, f.projectId, {
    branchId: f.branchId,
    eventId: appearance.id,
    expectedVersion: 1,
    label: 'Moved appearance',
    kind: 'appearance',
    entityVersionId: f.entity.versionId,
    expectedAge: character.age,
    time: { ...appearanceTime, from: 1990 },
  });
  const checked = await service.check(actor, f.projectId, f.branchId),
    knowledge = checked.issues.find((x) => x.type === 'early_knowledge')!;
  assert.deepEqual(knowledge.scenes, [early, late]);
  assert.equal(knowledge.factId, a.id);
  assert.ok(checked.issues.some((x) => x.type === 'age' && x.left === birth.versionId));
  const bounded = continuityIssues(
    Array.from({ length: 25 }, (_, i) => ({
      id: String(i),
      fact_id: String(i),
      subject_entity_id: f.entity.id,
      predicate: 'bounded',
      value: { type: 'string' as const, value: String(i) },
      story_time: time,
      sources: [],
    })),
    [],
    [],
  );
  assert.equal(bounded.length, 200);
  return { ...f, service, a, b, used, learned };
}
