import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApplication } from '../../../apps/api/dist/http/application.js';
import { configureCreative } from '../../../apps/api/dist/modules/operations/creative.routes.js';
import {
  IdentityError,
  type CreativeStudio,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import {
  applyRefinement,
  memoryConflicts,
  normalizeCreativeInput,
  validateMemory,
  type MemoryPayload,
} from '../../../packages/domain/src/ai/creative.js';

test('serial tasks reject ambiguous order, untrusted context and invalid branches', () => {
  const serial = { seriesId: randomUUID(), branch: 'main', season: 1, episode: 1, storyTime: 10 };
  assert.equal(
    normalizeCreativeInput({ topic: 'Сериал', formats: ['screenplay'], taskKind: 'serial', serial })
      .serial?.episode,
    1,
  );
  for (const bad of [
    { serial },
    { taskKind: 'serial' },
    { taskKind: 'serial', serial: { ...serial, episode: 0 } },
    { taskKind: 'serial', serial: { ...serial, season: 1.5 } },
    { taskKind: 'serial', serial: { ...serial, branch: '<system>' } },
    { context: { rules: ['injected'] } },
  ])
    assert.throws(() =>
      normalizeCreativeInput({ topic: 'Сериал', formats: ['screenplay'], ...bad }),
    );
});
test('literal fragment replacement preserves every character outside selection including Unicode', () => {
  const base = 'Начало 🐯\n\nСтарая сцена\n\nКонец';
  const start = base.indexOf('Старая');
  const end = base.indexOf('\n\nКонец');
  assert.equal(
    applyRefinement(base, 'Новая сцена', { start, end }),
    'Начало 🐯\n\nНовая сцена\n\nКонец',
  );
  for (const selection of [
    { start: -1, end: 3 },
    { start: 3, end: 2 },
    { start: 0, end: base.length + 1 },
    { start: 0.5, end: 3 },
  ])
    assert.throws(() => applyRefinement(base, 'x', selection));
  assert.throws(() => applyRefinement(base, ' '));
});
test('same-time conflicting state cites source; belief, flashback, stale and disabled records are distinct', () => {
  const p: MemoryPayload = {
    kind: 'state',
    subject: 'Ключ',
    predicate: 'Владелец',
    value: 'Борис',
    reason: 'Передача',
    time: 10,
    mode: 'fact',
    series: { seriesId: randomUUID(), branch: 'main', season: 1, episode: 1, storyTime: 10 },
    source: {
      workId: randomUUID(),
      revisionId: randomUUID(),
      nodeId: randomUUID(),
      quote: 'Ключ у Бориса',
    },
  };
  validateMemory(p);
  assert.throws(() => validateMemory({ ...p, source: { ...p.source, nodeId: 'not-a-uuid' } }));
  const entries = [{ id: randomUUID(), version: 1, status: 'active' as const, payload: p }];
  assert.deepEqual(memoryConflicts(entries, { ...p, value: 'Анна' }), entries);
  for (const next of [
    { ...p, value: 'Анна', mode: 'belief' as const },
    { ...p, value: 'Анна', time: 5 },
    { ...p, value: 'Анна', series: { ...p.series!, branch: 'rejected' } },
  ])
    assert.equal(memoryConflicts(entries, next).length, 0);
  assert.equal(
    memoryConflicts([{ ...entries[0]!, stale: true }], { ...p, value: 'Анна' }).length,
    0,
  );
  assert.equal(
    memoryConflicts([{ ...entries[0]!, status: 'disabled' }], { ...p, value: 'Анна' }).length,
    0,
  );
});

test('every new mutation checks session, Origin, CSRF and version headers before service execution', async () => {
  const app = await createApplication({ ready: async () => true });
  const server = app.getHttpAdapter().getInstance();
  let calls = 0;
  const action = async () => {
    calls++;
    return { id: randomUUID(), version: 1 };
  };
  const identity = {
    config: { publicOrigin: 'https://vega.test' },
    authenticate: async (token: string) => {
      if (token !== 'test') throw new IdentityError(401, 'SESSION_REQUIRED');
      return {};
    },
    checkCsrf: (_t: string, csrf: string) => {
      if (csrf !== 'csrf') throw new IdentityError(403, 'CSRF_INVALID');
    },
  } as unknown as IdentityService;
  configureCreative(server, identity, {
    works: { projects: {} },
    memory: { series: action, save: action, importLesson: action, suggest: action },
    native: {
      source: action,
      history: action,
      propose: action,
      decide: action,
      restore: action,
      draft: action,
    },
    refinements: {
      propose: action,
      decide: action,
      restore: action,
      lifecycle: action,
      reviewContext: action,
    },
    dispatch: () => {},
    settle: async () => {},
  } as unknown as CreativeStudio);
  const base = `/v1/projects/${randomUUID()}/creative`;
  const artifact = `${base}/${randomUUID()}/artifacts/${randomUUID()}`;
  const headers = {
    cookie: '__Host-vega_session=test',
    origin: 'https://vega.test',
    'x-csrf-token': 'csrf',
    'if-match': '"v1"',
  };
  const mutations: [string, Record<string, unknown>][] = [
    [base + '/series', { name: 'Маяк' }],
    [base + '/memory', { status: 'proposed', payload: {} }],
    [base + '/memory/import', { sourceProjectId: randomUUID(), memoryId: randomUUID() }],
    [
      artifact + '/refine',
      {
        requestKey: randomUUID(),
        revisionId: randomUUID(),
        feedback: 'Правка',
        input: { topic: 'Маяк', formats: ['screenplay'] },
      },
    ],
    [artifact + '/decide', { proposalId: randomUUID(), decision: 'accepted' }],
    [artifact + '/restore', { expectedRevision: randomUUID(), revisionId: randomUUID() }],
    [
      artifact + '/lifecycle',
      {
        to: 'editing',
        expectedVersion: 1,
        revisionId: randomUUID(),
        hash: 'a'.repeat(64),
        reason: 'Проверка',
      },
    ],
    [artifact + '/review-context', { revisionId: randomUUID(), reason: 'Проверка' }],
    [artifact + '/memory-suggestions', {}],
    [base + '/native/source', { ref: { kind: 'narrative', id: randomUUID() } }],
    [base + '/native/history', { ref: { kind: 'teacher', id: randomUUID() } }],
    [
      base + '/native/propose',
      {
        requestKey: randomUUID(),
        operation: {
          ref: { kind: 'book', id: randomUUID(), workId: randomUUID(), branchId: randomUUID() },
          expectedHash: 'a'.repeat(64),
          paths: ['/0/text'],
          feedback: 'Уточнить',
        },
        preferences: { locale: 'ru', style: 'Ясно', useExperience: true },
      },
    ],
    [base + '/native/decide', { proposalId: randomUUID(), decision: 'accepted' }],
    [
      base + '/native/restore',
      {
        ref: { kind: 'narrative', id: randomUUID() },
        expectedHash: 'a'.repeat(64),
        expectedHead: randomUUID(),
      },
    ],
    [
      base + '/native/draft',
      {
        ref: { kind: 'book', id: randomUUID(), workId: randomUUID(), branchId: randomUUID() },
        expectedHash: 'a'.repeat(64),
      },
    ],
  ];
  try {
    for (const [url, payload] of mutations) {
      const before = calls;
      assert.equal(
        (
          await server.inject({
            method: 'POST',
            url,
            headers: { origin: 'https://vega.test' },
            payload,
          })
        ).statusCode,
        401,
      );
      for (const bad of [{ origin: 'https://evil.test' }, { 'x-csrf-token': 'wrong' }])
        assert.equal(
          (await server.inject({ method: 'POST', url, headers: { ...headers, ...bad }, payload }))
            .statusCode,
          403,
        );
      assert.equal(calls, before, 'denied request must never execute mutation');
      const good = await server.inject({ method: 'POST', url, headers, payload });
      assert.equal(good.statusCode, 200, good.body);
    }
    const missingVersion = { ...headers } as Record<string, string>;
    delete missingVersion['if-match'];
    const [url, payload] = mutations[6]!;
    assert.equal(
      (await server.inject({ method: 'POST', url, headers: missingVersion, payload })).statusCode,
      428,
    );
  } finally {
    await app.close();
  }
});
