import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { verifyNativeStudioPanels } from '../../e2e/native-studios.spec.js';
import { randomUUID, randomBytes } from 'node:crypto';
import {
  AiCredentials,
  Assets,
  Rights,
  Books,
  Education,
  Comics,
  VisualBibles,
  Products,
  Coloring,
  Narratives,
  Storyboards,
  MediaSources,
  MediaTimelines,
  Layouts,
  CreativeStudio,
  WorkingDocuments,
  Collaboration,
  type Actor,
  type IdentityService,
  type CreativeProvider,
} from '../../../packages/application/dist/index.js';
import {
  educationTemplate,
  narrativeTemplate,
  productTemplate,
  coloringTemplate,
  layoutTemplate,
  creativeWireInput,
  canonicalJson,
  type NativeRef,
  type SnapshotNode,
  type ComicDocument,
} from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { directorFixture } from '../director/model.js';

export async function verifyNativeRefinement(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
  base: string,
  cookie: string,
) {
  const f = await directorFixture(pool, identity, actor);
  const { works, project } = f;
  const rights = new Rights(new Assets(works.projects, storage));
  const credentials = new AiCredentials(works.projects, randomBytes(32).toString('hex'));
  await credentials.save(
    actor,
    'sk-proj-' + 'synthetic-native-only'.repeat(4),
    (await credentials.status(actor)).version,
  );
  let counted = '';
  let calls = 0;
  let bad = false;
  const provider: CreativeProvider = {
    async count(input) {
      assert.equal(
        input.context!.native!.document,
        null,
        'full source must never reach a provider',
      );
      counted = canonicalJson(creativeWireInput(input));
      assert.equal(creativeWireInput(input).context!.native!.document, null);
      return 100;
    },
    async generate(input) {
      calls++;
      assert.equal(canonicalJson(creativeWireInput(input)), counted);
      const context = input.context!.native!;
      return {
        responseId: randomUUID(),
        model: 'gpt-6.1-sol',
        inputTokens: 100,
        outputTokens: 100,
        complete: true,
        output: {
          artifacts: [
            {
              format: input.formats[0],
              title: 'Предложение',
              summary: 'Изменение выбранных полей',
              sections: context.fields.map((field) => ({
                heading: bad ? '/id' : field.path,
                body: field.text + ' — уточнено',
              })),
              assumptions: [],
              factChecks: [],
            },
          ],
        },
      };
    },
  };
  const studio = new CreativeStudio(works, credentials, () => provider, rights);
  const direct = await f.director.save(actor, f.scope, f.document, 0);
  const books = new Books(works);
  const book = await books.create(actor, project.id, 'Рукопись', {
    language: 'ru',
    style: 'Literary',
    pov: 'third_limited',
    tense: 'past',
    font: 'DroidSansMono',
    fontSize: 12,
  });
  const chapter = book.nodes.find((n) => n.data.type === 'chapter')!;
  const bookNodes: SnapshotNode[] = [
    ...book.nodes,
    {
      id: randomUUID(),
      parentId: chapter.id,
      position: 1,
      kind: 'beat',
      data: { type: 'table', rows: [['Сигнал', 'Луна']] },
      text: 'Таблица',
    },
  ];
  const bookRev = await books.save(actor, book.scope, book.revision.id, bookNodes);
  const edu = new Education(rights);
  const learner = educationTemplate(randomUUID);
  const education = await edu.save(actor, project.id, { document: learner, expectedVersion: 0 });
  const teacher = await edu.saveKey(actor, project.id, {
    schemaVersion: 1,
    learnerRevisionId: education.id,
    learnerHash: education.hash,
    answers: [
      {
        taskId: learner.tasks[0]!.id,
        answer: 'PRIVATE_NATIVE_TEACHER',
        explanation: 'Только для преподавателя',
        rubricId: learner.tasks[0]!.rubric[0]!.id,
        points: 2,
      },
    ],
  });
  const narrative = await new Narratives(works.projects).save(actor, project.id, {
    document: narrativeTemplate(randomUUID),
    expectedVersion: 0,
  });
  const pd = productTemplate('poster');
  pd.objects.push({
    id: randomUUID(),
    kind: 'text',
    path: '',
    text: 'Афиша',
    font: 'DroidSansMono',
    fontSizeMm: 4,
    fill: '#000000',
    stroke: '#000000',
    strokeMm: 0,
    assetVersionId: null,
    alt: 'Подпись',
    x: 10,
    y: 10,
    width: 50,
    height: 20,
  });
  const product = await new Products(rights).save(actor, project.id, {
    document: pd,
    expectedVersion: 0,
  });
  const coloring = await new Coloring(rights).save(actor, project.id, {
    document: coloringTemplate(),
    expectedVersion: 0,
  });
  const panel = randomUUID();
  const comicDoc: ComicDocument = {
    schemaVersion: 1,
    title: 'Комикс',
    format: 'comic',
    direction: 'ltr',
    series: { id: randomUUID(), title: 'Серия' },
    issues: [
      {
        id: randomUUID(),
        title: 'Выпуск',
        chapters: [
          {
            id: randomUUID(),
            title: 'Глава',
            pages: [
              {
                id: randomUUID(),
                width: 210,
                height: 297,
                safe: 10,
                panels: [
                  { id: panel, x: 10, y: 10, width: 100, height: 100, order: 0, notes: 'Панель' },
                ],
              },
            ],
            chunks: [],
            spreads: [],
          },
        ],
      },
    ],
    imageLayers: [],
    languageLayers: [
      {
        id: randomUUID(),
        language: 'ru',
        direction: 'ltr',
        adaptation: 'original',
        objects: [
          {
            id: randomUUID(),
            panelId: panel,
            kind: 'speech',
            text: 'Реплика',
            x: 1,
            y: 1,
            width: 30,
            height: 20,
            fontSize: 4,
            order: 0,
            path: '',
          },
        ],
      },
    ],
  };
  const comic = await new Comics(new VisualBibles(rights)).save(actor, project.id, {
    document: comicDoc,
    expectedVersion: 0,
  });
  const bible = await new VisualBibles(rights).save(actor, project.id, {
    document: {
      schemaVersion: 1,
      title: 'Библия',
      style: 'Сдержанно',
      palette: ['#244b75'],
      forbidden: ['Копирование'],
      characters: [
        { id: randomUUID(), name: 'Хранитель', traits: ['Внимательный'], forbidden: [] },
      ],
      boards: [{ id: randomUUID(), title: 'Мир', refs: [] }],
      canonSnapshotId: null,
    },
    expectedVersion: 0,
  });
  const board = await new Storyboards(rights).save(actor, project.id, {
    document: {
      schemaVersion: 1,
      title: 'Раскадровка',
      panels: [
        {
          id: randomUUID(),
          source: {
            kind: 'director',
            projectId: project.id,
            workId: f.scope.workId,
            branchId: f.scope.branchId,
            revisionId: direct.id,
            fragmentId: f.document.scenes[0]!.shots[0]!.id,
          },
          description: 'Хранитель слушает',
          camera: 'Общий план',
          durationMs: 5000,
          location: 'Маяк',
          characters: ['Хранитель'],
          vfx: 'Туман',
          imageVersionId: null,
          notes: 'Заметка',
        },
      ],
    },
    expectedVersion: 0,
  });
  const timelines = new MediaTimelines(new MediaSources(rights));
  const timeline = await timelines.save(actor, project.id, {
    document: {
      schemaVersion: 1,
      title: 'Монтаж',
      storyboardRevisionId: null,
      fps: { numerator: 24, denominator: 1 },
      durationFrames: 48,
      tracks: [],
      markers: [{ id: randomUUID(), frame: 0, text: 'Начало' }],
      notes: 'Заметки',
    },
    expectedVersion: 0,
  });
  const timelineLock = await timelines.lock(actor, project.id, timeline.id, { action: 'acquire' });
  const layouts = new Layouts(rights);
  const layout = await layouts.save(actor, project.id, {
    document: layoutTemplate(randomUUID),
    expectedVersion: 0,
  });
  const layoutLock = await layouts.lock(actor, project.id, layout.id, 'acquire');
  const refs: NativeRef[] = [
    { kind: 'screenplay', id: f.source.id, workId: f.scope.workId, branchId: f.scope.branchId },
    { kind: 'book', id: bookRev.id, workId: book.scope.workId, branchId: book.scope.branchId },
    { kind: 'director', id: direct.id, workId: f.scope.workId, branchId: f.scope.branchId },
    ...([
      { kind: 'comic', id: comic.id },
      { kind: 'education', id: education.id },
      { kind: 'teacher', id: teacher.id },
      { kind: 'narrative', id: narrative.id },
      { kind: 'product', id: product.id },
      { kind: 'coloring', id: coloring.id },
      { kind: 'bible', id: bible.id },
      { kind: 'storyboard', id: board.id },
      { kind: 'timeline', id: timeline.id },
      { kind: 'layout', id: layout.id },
    ] as NativeRef[]),
  ];
  const headRefs: NativeRef[] = [];
  for (const ref of refs) {
    let token: string | undefined;
    if (ref.kind === 'timeline') {
      token = (
        await timelines.lock(actor, project.id, ref.id, {
          action: 'acquire',
          token: timelineLock.token,
        })
      ).token;
    }
    if (ref.kind === 'layout') {
      token = (await layouts.lock(actor, project.id, ref.id, 'acquire', layoutLock.token)).token;
    }
    const source = await studio.native.source(actor, project.id, ref);
    assert.ok(source.fields.length, ref.kind);
    const field =
      source.fields.find((p) => p.path.includes('/rows/')) ??
      source.fields.find(
        (p) =>
          p.path.endsWith('/text') ||
          p.path.endsWith('/prompt') ||
          p.path.endsWith('/description') ||
          p.path.endsWith('/answer') ||
          p.path.endsWith('/header'),
      ) ??
      source.fields[0]!;
    const body = {
      requestKey: randomUUID(),
      operation: {
        ref,
        expectedHash: source.hash,
        paths: [field.path],
        feedback: 'Уточнить выбранное поле',
      },
      preferences: { locale: 'ru', style: 'Лаконично', useExperience: true },
    };
    const request = await studio.native.propose(actor, project.id, body);
    assert.equal((await studio.native.propose(actor, project.id, body)).id, request.id);
    await Promise.all([
      studio.execute(actor, project.id, request.id),
      studio.execute(actor, project.id, request.id),
    ]);
    assert.equal((await studio.get(actor, project.id, request.id)).state, 'completed');
    assert.equal(
      (await studio.native.source(actor, project.id, ref)).headId,
      ref.id,
      'proposal cannot overwrite source',
    );
    const accepted = await studio.native.decide(actor, project.id, request.id, 'accepted', token);
    assert.ok(accepted.ref);
    assert.equal(
      (await studio.native.decide(actor, project.id, request.id, 'accepted', token)).ref?.id,
      accepted.ref!.id,
    );
    const after = await studio.native.source(actor, project.id, accepted.ref!);
    assert.notEqual(after.ref.id, ref.id);
    const expected = structuredClone(source.document) as Record<string, unknown>;
    const path = field.path.slice(1).split('/');
    let at = expected;
    for (const part of path.slice(0, -1)) at = at[part] as Record<string, unknown>;
    at[path.at(-1)!] = field.text + ' — уточнено';
    if (ref.kind === 'director')
      expected.revisionId = (after.document as { revisionId: string }).revisionId;
    assert.deepEqual(
      after.document,
      expected,
      ref.kind + ': unrelated data and stable IDs must be preserved',
    );
    const restored = await studio.native.restore(
      actor,
      project.id,
      ref,
      after.hash,
      after.ref.id,
      token,
    );
    const back = await studio.native.source(actor, project.id, restored.ref);
    const original = structuredClone(source.document) as Record<string, unknown>;
    if (ref.kind === 'director')
      original.revisionId = (back.document as { revisionId: string }).revisionId;
    assert.deepEqual(back.document, original, ref.kind + ': restore must use real versioning');
    await assert.rejects(
      studio.native.restore(actor, project.id, ref, after.hash, after.ref.id, token),
      /VERSION_CONFLICT/,
    );
    const reject = await studio.native.propose(actor, project.id, {
      ...body,
      requestKey: randomUUID(),
      operation: { ...body.operation, ref: restored.ref, expectedHash: back.hash },
    });
    await studio.execute(actor, project.id, reject.id);
    await studio.native.decide(actor, project.id, reject.id, 'rejected', token);
    assert.equal(
      (await studio.native.source(actor, project.id, restored.ref)).headId,
      restored.ref.id,
    );
    const h = await studio.native.history(actor, project.id, restored.ref);
    assert.ok(h.versions.length >= 3);
    assert.ok(h.proposals.some((p) => p.state === 'accepted'));
    headRefs.push(restored.ref);
    if (ref.kind === 'timeline')
      await timelines.lock(actor, project.id, restored.ref.id, {
        action: 'release',
        token: token!,
      });
    if (ref.kind === 'layout')
      await layouts.lock(actor, project.id, restored.ref.id, 'release', token!);
  }
  await verifyNativeStudioPanels(studio, actor, project.id, headRefs, base, cookie);
  let currentBook = headRefs.find((r) => r.kind === 'book')!;
  const bookScope = studio.native.adapters.scope(actor, project.id, currentBook);
  const frozen = await studio.native.source(actor, project.id, currentBook);
  for (const to of ['editing', 'approved'] as const) {
    const work = await works.projects.run(actor, (c) => works.lockWork(c, bookScope));
    await works.lifecycle(actor, bookScope, {
      to,
      expectedVersion: work.version,
      revisionId: currentBook.id,
      hash: frozen.hash,
      reason: 'Проверка защиты утверждённого оригинала',
    });
  }
  await assert.rejects(
    studio.native.propose(actor, project.id, {
      requestKey: randomUUID(),
      operation: {
        ref: currentBook,
        expectedHash: frozen.hash,
        paths: [frozen.fields[0]!.path],
        feedback: 'Защищённый оригинал',
      },
      preferences: { locale: 'ru', style: 'Ясно', useExperience: true },
    }),
    /NEW_DRAFT_REQUIRED/,
  );
  const approvedId = currentBook.id;
  currentBook = (await studio.native.draft(actor, project.id, currentBook, frozen.hash)).ref;
  assert.notEqual(currentBook.id, approvedId);
  assert.deepEqual(
    (await studio.native.source(actor, project.id, { ...currentBook, id: approvedId })).document,
    frozen.document,
  );
  const clean = await studio.native.source(actor, project.id, currentBook);
  await assert.rejects(
    studio.native.propose(actor, project.id, {
      requestKey: randomUUID(),
      operation: {
        ref: currentBook,
        expectedHash: clean.hash,
        paths: ['/0/id'],
        feedback: 'Нельзя менять ID',
      },
      preferences: { locale: 'ru', style: 'Ясно', useExperience: true },
    }),
    /SELECTION_INVALID/,
  );
  bad = true;
  const malformed = await studio.native.propose(actor, project.id, {
    requestKey: randomUUID(),
    operation: {
      ref: currentBook,
      expectedHash: clean.hash,
      paths: [clean.fields[0]!.path],
      feedback: 'Проверка',
    },
    preferences: { locale: 'ru', style: 'Ясно', useExperience: true },
  });
  await studio.execute(actor, project.id, malformed.id);
  assert.equal((await studio.get(actor, project.id, malformed.id)).state, 'failed');
  assert.equal((await studio.native.source(actor, project.id, currentBook)).headId, currentBook.id);
  bad = false;
  const working = new WorkingDocuments(works);
  const scope = studio.native.adapters.scope(actor, project.id, currentBook);
  const doc = await working.open(actor, scope);
  const textNode = doc.nodes.find((n) => n.text)!;
  await working.command(actor, scope, {
    documentId: doc.id,
    epoch: doc.epoch,
    expectedVersion: doc.version,
    command: {
      type: 'update',
      nodeId: textNode.id,
      data: textNode.data,
      text: (textNode.text ?? '') + ' Ручная правка',
    },
  });
  const beforeCalls = calls;
  const pending = {
    requestKey: randomUUID(),
    operation: {
      ref: currentBook,
      expectedHash: clean.hash,
      paths: [clean.fields[0]!.path],
      feedback: 'Не терять рабочий текст',
    },
    preferences: { locale: 'ru', style: 'Ясно', useExperience: true },
  };
  await assert.rejects(studio.native.propose(actor, project.id, pending), /SNAPSHOT_REQUIRED/);
  assert.equal(calls, beforeCalls);
  const sync = new Collaboration(works);
  const initial = await sync.exchange(actor, scope, { documentId: doc.id, epoch: doc.epoch });
  await assert.rejects(studio.native.propose(actor, project.id, pending), /SNAPSHOT_REQUIRED/);
  const checkpoint = await sync.snapshot(actor, scope, {
    documentId: doc.id,
    epoch: doc.epoch,
    sequence: initial.sequence,
    expectedHead: currentBook.id,
  });
  currentBook = { ...currentBook, id: checkpoint.id };
  const snap = await studio.native.source(actor, project.id, currentBook);
  const selectedPath =
    '/' + (snap.document as SnapshotNode[]).findIndex((n) => n.id === textNode.id) + '/text';
  const collective = await studio.native.propose(actor, project.id, {
    ...pending,
    requestKey: randomUUID(),
    operation: {
      ...pending.operation,
      ref: currentBook,
      expectedHash: snap.hash,
      paths: [selectedPath],
    },
  });
  await studio.execute(actor, project.id, collective.id);
  const peer = new Y.Doc();
  Y.applyUpdate(peer, Buffer.from(initial.update, 'base64'));
  const vector = Buffer.from(Y.encodeStateVector(peer)).toString('base64');
  const accepted = await studio.native.decide(actor, project.id, collective.id, 'accepted');
  const update = await sync.exchange(actor, scope, {
    documentId: doc.id,
    epoch: doc.epoch,
    vector,
  });
  Y.applyUpdate(peer, Buffer.from(update.update, 'base64'));
  assert.equal(
    peer.getText(textNode.id).toString(),
    (textNode.text ?? '') + ' Ручная правка — уточнено',
  );
  assert.equal(update.epoch, doc.epoch);
  assert.equal(update.sequence, initial.sequence + 1);
  assert.deepEqual(
    (await studio.native.source(actor, project.id, accepted.ref!)).document,
    update.nodes,
  );
  const back = await studio.native.restore(
    actor,
    project.id,
    currentBook,
    (await studio.native.source(actor, project.id, accepted.ref!)).hash,
    accepted.ref!.id,
  );
  const restoredUpdate = await sync.exchange(actor, scope, {
    documentId: doc.id,
    epoch: doc.epoch,
  });
  const restoredPeer = new Y.Doc();
  Y.applyUpdate(restoredPeer, Buffer.from(restoredUpdate.update, 'base64'));
  assert.equal(
    restoredPeer.getText(textNode.id).toString(),
    (textNode.text ?? '') + ' Ручная правка',
  );
  assert.deepEqual(
    (await studio.native.source(actor, project.id, back.ref)).document,
    restoredUpdate.nodes,
  );
  const raceBase = await studio.native.source(actor, project.id, back.ref);
  const race = await studio.native.propose(actor, project.id, {
    ...pending,
    requestKey: randomUUID(),
    operation: {
      ...pending.operation,
      ref: back.ref,
      expectedHash: raceBase.hash,
      paths: [selectedPath],
    },
  });
  await studio.execute(actor, project.id, race.id);
  const raceVector = Y.encodeStateVector(restoredPeer);
  restoredPeer.getText(textNode.id).insert(0, 'Правка коллеги. ');
  await sync.exchange(actor, scope, {
    documentId: doc.id,
    epoch: doc.epoch,
    messageId: randomUUID(),
    update: Buffer.from(Y.encodeStateAsUpdate(restoredPeer, raceVector)).toString('base64'),
  });
  await assert.rejects(
    studio.native.decide(actor, project.id, race.id, 'accepted'),
    /SNAPSHOT_REQUIRED/,
  );
  await assert.rejects(
    studio.native.restore(actor, project.id, currentBook, raceBase.hash, back.ref.id),
    /SNAPSHOT_REQUIRED/,
  );
  const survived = await sync.exchange(actor, scope, { documentId: doc.id, epoch: doc.epoch });
  assert.ok(survived.nodes.find((n) => n.id === textNode.id)!.text!.startsWith('Правка коллеги. '));
  await studio.native.decide(actor, project.id, race.id, 'rejected');
  peer.destroy();
  restoredPeer.destroy();
  const deny = randomUUID();
  await works.projects.run(actor, (c) =>
    c.query(
      "INSERT INTO access_grants(id,organization_id,principal_kind,principal_id,action,effect,project_id,created_by) VALUES($1,$2,'user',$3,'works.approve','deny',$4,$3)",
      [deny, actor.organizationId, actor.userId, project.id],
    ),
  );
  await assert.rejects(
    studio.native.source(actor, project.id, { kind: 'teacher', id: teacher.id }),
    /ACCESS_DENIED/,
  );
  await assert.rejects(
    studio.native.history(actor, project.id, { kind: 'teacher', id: teacher.id }),
    /ACCESS_DENIED/,
  );
  await works.projects.run(actor, (c) =>
    c.query('DELETE FROM access_grants WHERE organization_id=$1 AND id=$2', [
      actor.organizationId,
      deny,
    ]),
  );
  const foreign = await works.projects.run({ ...actor, organizationId: randomUUID() }, (c) =>
    c.query('SELECT id FROM native_refinements'),
  );
  assert.equal(foreign.rowCount, 0);
  assert.equal(calls, 42);
  assert.doesNotMatch(
    JSON.stringify(await edu.get(actor, project.id, education.id)),
    /PRIVATE_NATIVE_TEACHER/,
  );
}
