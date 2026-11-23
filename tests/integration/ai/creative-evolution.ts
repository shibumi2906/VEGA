import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  AiCredentials,
  CreativeStudio,
  type Actor,
  type CreativeProvider,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import {
  creativeFormats,
  type CreativeGenerationInput,
  type MemoryPayload,
} from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { aiFixture } from './fixture.js';

export async function verifyCreativeEvolution(pool: Pool, identity: IdentityService, actor: Actor) {
  const { works, project } = await aiFixture(pool, identity, actor);
  await works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES(gen_random_uuid(),$1,'user',$2,'works.export','allow',$3,$2)",
      [actor.organizationId, actor.userId, project.id],
    ),
  );
  const credentials = new AiCredentials(works.projects, randomBytes(32).toString('hex'));
  await credentials.save(
    actor,
    'sk-proj-' + 'synthetic-evolution-only'.repeat(3),
    (await credentials.status(actor)).version,
  );
  let calls = 0;
  let counted: CreativeGenerationInput | undefined;
  let sent: CreativeGenerationInput | undefined;
  const provider: CreativeProvider = {
    async count(input) {
      counted = structuredClone(input);
      return 100;
    },
    async generate(input) {
      calls++;
      sent = structuredClone(input);
      assert.deepEqual(
        input,
        counted,
        'count and generation must use identical persisted snapshot',
      );
      return {
        responseId: randomUUID(),
        model: 'gpt-6.1-sol',
        inputTokens: 100,
        outputTokens: 100,
        complete: true,
        output: {
          artifacts: input.formats.map((format) => ({
            format,
            title: 'Маяк',
            summary: 'Серия',
            sections: [
              {
                heading: 'Сцена',
                body: input.context?.refinement
                  ? 'Исправленный фрагмент.'
                  : 'Анна отдала ключ Борису. Борис ранен. Анна не знает тайну. Улика ещё не раскрыта.',
              },
            ],
            assumptions: [],
            factChecks: [],
          })),
        },
      };
    },
  };
  const studio = new CreativeStudio(works, credentials, () => provider);
  let deniedTarget: { requestId: string; workId: string; refinementId: string } | undefined;
  const make = async (input: unknown) => {
    const r = await studio.start(actor, project.id, randomUUID(), input);
    await studio.execute(actor, project.id, r.id);
    const result = await studio.get(actor, project.id, r.id);
    assert.equal(result.state, 'completed');
    return result;
  };
  // All twelve available text tasks share the same refinement workflow.
  for (const format of creativeFormats) {
    const result = await make({ topic: 'Маяк', formats: [format.id] });
    const initial = result.artifacts[0]!;
    await studio.save(
      actor,
      project.id,
      result.id,
      initial.workId,
      initial.revisionId,
      initial.text + '\n\nРучная правка редактора.',
    );
    const a = (await studio.get(actor, project.id, result.id)).artifacts[0]!;
    const opts = {
      requestKey: randomUUID(),
      revisionId: a.revisionId,
      feedback: 'Уточнить первое предложение',
      selection: { start: 0, end: 1 },
      input: { ...result.input, topic: 'Уточнённый маяк' },
    };
    const request = await studio.refinements.propose(actor, project.id, result.id, a.workId, opts);
    deniedTarget = { requestId: result.id, workId: a.workId, refinementId: request.id };
    const duplicate = await studio.refinements.propose(
      actor,
      project.id,
      result.id,
      a.workId,
      opts,
    );
    assert.equal(request.id, duplicate.id);
    await Promise.all([
      studio.execute(actor, project.id, request.id),
      studio.execute(actor, project.id, request.id),
    ]);
    const h = await studio.refinements.history(actor, project.id, result.id, a.workId);
    assert.equal(h.proposals.length, 1);
    assert.equal(
      (await studio.get(actor, project.id, result.id)).artifacts[0]!.text,
      a.text,
      'proposal must not overwrite source',
    );
    await studio.refinements.decide(actor, project.id, result.id, a.workId, request.id, 'accepted');
    const changed = (await studio.get(actor, project.id, result.id)).artifacts[0]!;
    assert.equal(changed.text, 'Исправленный фрагмент.' + a.text.slice(1));
    assert.equal(changed.brief.topic, 'Уточнённый маяк');
    const candidate = (await studio.memory.list(actor, project.id)).entries.find(
      (e) => e.id === request.id,
    );
    assert.equal(candidate?.status, 'proposed', 'accepting text does not activate a lesson');
    assert.equal(candidate?.payload.before, a.text.slice(0, 4000));
    await studio.refinements.decide(actor, project.id, result.id, a.workId, request.id, 'accepted');
    await assert.rejects(
      studio.save(actor, project.id, result.id, a.workId, a.revisionId, 'Старая правка'),
      /REVISION_CONFLICT/,
    );
    await studio.refinements.restore(
      actor,
      project.id,
      result.id,
      a.workId,
      changed.revisionId,
      a.revisionId,
    );
    const restored = (await studio.get(actor, project.id, result.id)).artifacts[0]!;
    assert.equal(restored.text, a.text);
    assert.equal(
      restored.brief.topic,
      result.input.topic,
      'restore must restore the task context of that revision',
    );
    assert.equal(
      restored.context?.hash,
      result.context?.hash,
      'restored text cannot borrow a newer unrelated context',
    );
    assert.notEqual(restored.revisionId, a.revisionId);
    const file = await studio.export(actor, project.id, result.id, a.workId);
    assert.ok(file.filename.includes(restored.revisionId.slice(0, 8)));
    const rejected = await studio.refinements.propose(actor, project.id, result.id, a.workId, {
      requestKey: randomUUID(),
      revisionId: restored.revisionId,
      feedback: 'Переписать весь документ',
      input: result.input,
    });
    await studio.execute(actor, project.id, rejected.id);
    await studio.refinements.decide(
      actor,
      project.id,
      result.id,
      a.workId,
      rejected.id,
      'rejected',
    );
    assert.equal(
      (await studio.get(actor, project.id, result.id)).artifacts[0]!.revisionId,
      restored.revisionId,
      'rejected whole-document proposal cannot create a revision',
    );
  }
  const denyId = randomUUID();
  await works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,work_id,created_by) VALUES($1,$2,'user',$3,'works.read','deny',$4,$5,$3)",
      [denyId, actor.organizationId, actor.userId, project.id, deniedTarget!.workId],
    ),
  );
  await assert.rejects(studio.get(actor, project.id, deniedTarget!.requestId), /ACCESS_DENIED/);
  await assert.rejects(studio.get(actor, project.id, deniedTarget!.refinementId), /ACCESS_DENIED/);
  await assert.rejects(
    studio.refinements.history(actor, project.id, deniedTarget!.requestId, deniedTarget!.workId),
    /ACCESS_DENIED/,
  );
  await works.projects.run(actor, (c) =>
    c.query('DELETE FROM access_grants WHERE organization_id=$1 AND id=$2', [
      actor.organizationId,
      denyId,
    ]),
  );
  const series = await studio.memory.series(actor, project.id, 'Маяк на соляном море');
  const seriesId = series[0]!.id as string;
  const serial = { seriesId, branch: 'main', season: 1, episode: 1, storyTime: 10 };
  const input = {
    topic: 'Ключ, ранение и тайна',
    formats: ['screenplay'],
    taskKind: 'serial',
    serial,
  };
  const first = await make(input);
  let a = first.artifacts[0]!;
  await assert.rejects(
    studio.start(actor, project.id, randomUUID(), input),
    /SERIAL_EPISODE_EXISTS/,
  );
  await assert.rejects(
    studio.start(actor, project.id, randomUUID(), {
      ...input,
      serial: { ...serial, episode: 2, storyTime: 20 },
    }),
    /MEMORY_REQUIRED/,
  );
  await assert.rejects(
    studio.memory.suggest(actor, project.id, first.id, a.workId),
    /APPROVED_SOURCE_REQUIRED/,
  );
  for (const to of ['editing', 'approved'] as const) {
    await studio.refinements.lifecycle(actor, project.id, first.id, a.workId, {
      to,
      expectedVersion: a.workVersion,
      revisionId: a.revisionId,
      hash: a.hash,
      reason: 'Контрольная приёмка',
    });
    a = (await studio.get(actor, project.id, first.id)).artifacts[0]!;
  }
  const suggestions = await studio.memory.suggest(actor, project.id, first.id, a.workId);
  await assert.rejects(
    studio.refinements.propose(actor, project.id, first.id, a.workId, {
      requestKey: randomUUID(),
      revisionId: a.revisionId,
      feedback: 'Нельзя платить за неприменимое предложение',
      input: first.input,
    }),
    /NEW_DRAFT_REQUIRED/,
  );
  assert.ok(suggestions.length > 0);
  assert.equal(
    (await studio.memory.suggest(actor, project.id, first.id, a.workId)).length,
    suggestions.length,
  );
  const source = {
    workId: a.workId,
    revisionId: a.revisionId,
    nodeId: a.sourceNodeId!,
    quote: 'Анна отдала ключ Борису.',
  };
  const payload: MemoryPayload = {
    kind: 'state',
    subject: 'Ключ',
    predicate: 'Владелец',
    value: 'Борис',
    reason: 'Передача ключа',
    time: 10,
    mode: 'fact',
    series: serial,
    source,
  };
  const fact = await studio.memory.save(actor, project.id, { status: 'active', payload });
  const lesson = await studio.memory.save(actor, project.id, {
    status: 'proposed',
    payload: {
      ...payload,
      kind: 'lesson',
      subject: 'Стиль',
      predicate: 'Диалог',
      value: 'Короткие реплики',
      format: 'screenplay',
    },
  });
  await studio.memory.save(actor, project.id, {
    id: lesson.id,
    expectedVersion: lesson.version,
    status: 'active',
    payload: {
      ...payload,
      kind: 'lesson',
      subject: 'Стиль',
      predicate: 'Диалог',
      value: 'Короткие реплики',
      format: 'screenplay',
    },
  });
  await assert.rejects(
    studio.memory.save(actor, project.id, {
      id: lesson.id,
      expectedVersion: 1,
      status: 'active',
      payload,
    }),
    /VERSION_CONFLICT/,
  );
  await assert.rejects(
    studio.memory.save(actor, project.id, {
      status: 'active',
      payload: { ...payload, value: 'Анна' },
    }),
    /CONFLICT_REQUIRES_DECISION/,
  );
  // A belief is not an objective contradiction; future story time and other branches stay out.
  await studio.memory.save(actor, project.id, {
    status: 'active',
    payload: {
      ...payload,
      kind: 'knowledge',
      subject: 'Анна',
      predicate: 'Тайна',
      value: 'Не знает',
    },
  });
  await studio.memory.save(actor, project.id, {
    status: 'active',
    payload: { ...payload, subject: 'Борис', predicate: 'Здоровье', value: 'Ранен' },
  });
  await studio.memory.save(actor, project.id, {
    status: 'active',
    payload: {
      ...payload,
      kind: 'thread',
      subject: 'Улика',
      predicate: 'Развязка',
      value: 'Открыта',
    },
  });
  await studio.memory.save(actor, project.id, {
    status: 'active',
    payload: {
      ...payload,
      kind: 'knowledge',
      subject: 'Зритель',
      predicate: 'Тайна',
      value: 'Знает',
    },
  });
  await studio.memory.save(actor, project.id, {
    status: 'active',
    payload: { ...payload, subject: 'Будущий факт', time: 100 },
  });
  const next = { ...input, serial: { ...serial, episode: 2, storyTime: 20 } };
  const second = await make(next);
  const remembered = sent!.context!.entries;
  assert.ok(remembered.some((e) => e.id === fact.id));
  assert.ok(remembered.some((e) => e.id === lesson.id));
  const ranked = [];
  for (let i = 0; i < 14; i++)
    ranked.push(
      await studio.memory.save(actor, project.id, {
        status: 'active',
        payload: {
          ...payload,
          kind: 'lesson',
          subject: 'Стиль',
          value: 'Другое правило ' + String.fromCharCode(0x410 + i),
        },
      }),
    );
  const last = ranked.sort((x, y) => x.id.localeCompare(y.id)).at(-1)!;
  await studio.memory.save(actor, project.id, {
    id: last.id,
    expectedVersion: 1,
    status: 'active',
    payload: { ...payload, kind: 'lesson', subject: 'Стиль', value: 'Ключ: проверять владельца' },
  });
  const rankedContext = await works.projects.run(actor, (c) =>
    studio.memory.context(c, actor, project.id, second.input),
  );
  assert.equal(
    rankedContext.entries.filter((e) => e.payload.kind === 'lesson')[0]?.id,
    last.id,
    'Cyrillic relevance must beat UUID ordering',
  );
  const noExperience = await works.projects.run(actor, (c) =>
    studio.memory.context(c, actor, project.id, { ...second.input, useExperience: false }),
  );
  assert.equal(
    noExperience.entries.some((e) => e.payload.kind === 'lesson'),
    false,
  );
  assert.equal(
    remembered.some((e) => e.payload.subject === 'Будущий факт'),
    false,
  );
  const flashbackContext = await works.projects.run(actor, (c) =>
    studio.memory.context(c, actor, project.id, {
      ...second.input,
      serial: { ...serial, episode: 2, storyTime: 5 },
    }),
  );
  assert.ok(flashbackContext.entries.some((e) => e.payload.subject === 'Зритель'));
  assert.equal(
    flashbackContext.entries.some((e) => e.payload.subject === 'Ключ'),
    false,
  );
  const flashback = await make({ ...input, serial: { ...serial, episode: 3, storyTime: 5 } }).catch(
    (e) => e,
  );
  // Episode 2 is deliberately not approved: it cannot silently become canonical past.
  assert.match(String(flashback), /MEMORY_REQUIRED/);
  const otherBranch = await make({ ...input, serial: { ...serial, branch: 'alternative' } });
  assert.equal(
    otherBranch.context?.entries.some((e) => e.id === fact.id),
    false,
  );
  let secondArtifact = second.artifacts[0]!;
  const proposal = await studio.refinements.propose(
    actor,
    project.id,
    second.id,
    secondArtifact.workId,
    {
      requestKey: randomUUID(),
      revisionId: secondArtifact.revisionId,
      feedback: 'Проверить согласованность',
      input: second.input,
    },
  );
  await studio.execute(actor, project.id, proposal.id);
  await studio.memory.save(actor, project.id, {
    status: 'active',
    payload: { ...payload, value: 'Анна' },
    overrideReason: 'Явный реткон: ключ возвращён в этой сцене',
  });
  assert.equal((await studio.get(actor, project.id, second.id)).contextStale, true);
  await assert.rejects(
    studio.export(actor, project.id, second.id, secondArtifact.workId),
    /CONTEXT_STALE/,
  );
  await assert.rejects(
    studio.refinements.decide(
      actor,
      project.id,
      second.id,
      secondArtifact.workId,
      proposal.id,
      'accepted',
    ),
    /CONTEXT_STALE/,
  );
  await studio.refinements.decide(
    actor,
    project.id,
    second.id,
    secondArtifact.workId,
    proposal.id,
    'rejected',
  );
  const fresh = await studio.refinements.propose(
    actor,
    project.id,
    second.id,
    secondArtifact.workId,
    {
      requestKey: randomUUID(),
      revisionId: secondArtifact.revisionId,
      feedback: 'Уточнить после реткона',
      input: second.input,
    },
  );
  await studio.execute(actor, project.id, fresh.id);
  await studio.refinements.decide(
    actor,
    project.id,
    second.id,
    secondArtifact.workId,
    fresh.id,
    'accepted',
  );
  const freshArtifact = (await studio.get(actor, project.id, second.id)).artifacts[0]!;
  assert.equal(freshArtifact.contextStale, false);
  await studio.refinements.restore(
    actor,
    project.id,
    second.id,
    secondArtifact.workId,
    freshArtifact.revisionId,
    secondArtifact.revisionId,
  );
  secondArtifact = (await studio.get(actor, project.id, second.id)).artifacts[0]!;
  assert.equal(
    secondArtifact.contextStale,
    true,
    'restoring older text must restore older canon context',
  );
  const ast = await works.revision(actor, secondArtifact, secondArtifact.revisionId);
  const tampered = structuredClone(ast.nodes);
  const root = tampered.find((n) => n.kind === 'root')!;
  root.data.type = 'ordinary_document';
  root.data.requestId = randomUUID();
  await works.save(actor, secondArtifact, secondArtifact.revisionId, tampered);
  secondArtifact = (await studio.get(actor, project.id, second.id)).artifacts[0]!;
  await assert.rejects(
    studio.native.source(actor, project.id, {
      kind: 'screenplay',
      id: secondArtifact.revisionId,
      workId: secondArtifact.workId,
      branchId: secondArtifact.branchId,
    }),
    /NATIVE_USE_CREATIVE_REFINEMENT/,
  );
  await works.lifecycle(actor, secondArtifact, {
    to: 'editing',
    expectedVersion: secondArtifact.workVersion,
    revisionId: secondArtifact.revisionId,
    hash: secondArtifact.hash,
    reason: 'Редактура',
  });
  secondArtifact = (await studio.get(actor, project.id, second.id)).artifacts[0]!;
  await assert.rejects(
    works.lifecycle(actor, secondArtifact, {
      to: 'approved',
      expectedVersion: secondArtifact.workVersion,
      revisionId: secondArtifact.revisionId,
      hash: secondArtifact.hash,
      reason: 'Нельзя обойти изменением метаданных',
    }),
    /CONTEXT_STALE/,
  );
  await studio.refinements.reviewContext(
    actor,
    project.id,
    second.id,
    secondArtifact.workId,
    secondArtifact.revisionId,
    'Проверены передача ключа и последствия реткона',
  );
  let reviewed = (await studio.get(actor, project.id, second.id)).artifacts[0]!;
  assert.equal(reviewed.contextReviewed, true);
  await studio.export(actor, project.id, second.id, reviewed.workId);
  if (reviewed.workState === 'working')
    await studio.refinements.lifecycle(actor, project.id, second.id, reviewed.workId, {
      to: 'editing',
      expectedVersion: reviewed.workVersion,
      revisionId: reviewed.revisionId,
      hash: reviewed.hash,
      reason: 'Проверка',
    });
  reviewed = (await studio.get(actor, project.id, second.id)).artifacts[0]!;
  await works.lifecycle(actor, reviewed, {
    to: 'approved',
    expectedVersion: reviewed.workVersion,
    revisionId: reviewed.revisionId,
    hash: reviewed.hash,
    reason: 'Проверено через общий lifecycle',
  });
  // Company library is opt-in, requires admin publication and explicit project adoption.
  const published = await studio.memory.save(actor, project.id, {
    status: 'active',
    payload: { ...payload, kind: 'lesson', scope: 'company', value: 'Ясный ритм сцен' },
  });
  await assert.rejects(
    studio.memory.save({ ...actor, role: 'member' }, project.id, {
      status: 'active',
      payload: { ...payload, kind: 'lesson', scope: 'company', value: 'Нельзя публиковать' },
    }),
    /COMPANY_ADMIN_REQUIRED/,
  );
  const other = await aiFixture(pool, identity, actor);
  const library = await studio.memory.shared(actor, other.project.id);
  assert.ok(library.some((e) => e.id === published.id));
  const imported = await studio.memory.importLesson(
    actor,
    other.project.id,
    project.id,
    published.id,
  );
  const importedEntry = (await studio.memory.list(actor, other.project.id)).entries.find(
    (e) => e.id === imported.id,
  )!;
  assert.equal(importedEntry.status, 'proposed');
  assert.equal(importedEntry.payload.series, undefined);
  assert.equal(importedEntry.payload.source.projectId, project.id);
  const history = await works.projects.run(actor, (c) =>
    c.query(
      'SELECT version,status FROM creative_memory_history WHERE memory_id=$1 ORDER BY version',
      [fact.id],
    ),
  );
  assert.deepEqual(
    history.rows.map((r) => r.status),
    ['active', 'disabled'],
  );
  // Approved source stays immutable; new draft invalidates dependent memory until reviewed.
  await assert.rejects(
    studio.save(actor, project.id, first.id, a.workId, a.revisionId, 'Нельзя'),
    /NEW_DRAFT_REQUIRED/,
  );
  await studio.refinements.lifecycle(actor, project.id, first.id, a.workId, {
    to: 'working',
    expectedVersion: a.workVersion,
    revisionId: a.revisionId,
    hash: a.hash,
    reason: 'Новая редакция',
  });
  assert.ok(
    (await studio.memory.list(actor, project.id)).entries
      .filter((e) => e.payload.kind !== 'lesson')
      .some((e) => e.stale),
  );
  const foreign = await works.projects.run({ ...actor, organizationId: randomUUID() }, (c) =>
    c.query('SELECT id FROM creative_memory'),
  );
  assert.equal(foreign.rowCount, 0);
  assert.ok(calls >= 27);
  assert.ok((await studio.info(actor, project.id)).quota.used <= 200000);
}
