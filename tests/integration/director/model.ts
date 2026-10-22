import { readFileSync } from 'node:fs';
import { directorDocumentSchema } from '../../../packages/domain/dist/index.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  Director,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { DirectorDocument } from '../../../packages/domain/dist/index.js';
import { aiFixture } from '../ai/fixture.js';
export async function directorFixture(pool: Pool, identity: IdentityService, actor: Actor) {
  const { works, project } = await aiFixture(pool, identity, actor),
    scope = await works.projects.run(actor, (c) =>
      works.repository.create(c, actor.organizationId, project.id, 'Director source'),
    );
  const root = randomUUID(),
    scene = randomUUID(),
    action = randomUUID(),
    scene2 = randomUUID();
  const nodes = [
    { id: root, parentId: null, kind: 'root' as const, position: 0, data: {} },
    {
      id: scene,
      parentId: root,
      kind: 'scene' as const,
      position: 0,
      data: { sceneNumber: '2A' },
      text: 'INT. LAB - NIGHT',
    },
    {
      id: action,
      parentId: scene,
      kind: 'shot' as const,
      position: 0,
      data: { type: 'action' },
      text: 'The keeper listens.',
    },
    {
      id: scene2,
      parentId: root,
      kind: 'scene' as const,
      position: 1,
      data: { sceneNumber: '2B' },
      text: 'EXT. MOON - NIGHT',
    },
  ];
  const source = await works.save(actor, scope, null, nodes);
  const document: DirectorDocument = {
    schemaVersion: 1,
    revisionId: randomUUID(),
    source: { ...scope, revisionId: source.id, hash: source.hash },
    title: 'Контрольный режиссёрский документ',
    episode: '1',
    targetMs: 10000,
    transitionProfile: 'cuts',
    productionNotes: 'Production notes',
    scenes: [
      {
        id: scene,
        number: '2A',
        title: 'Лаборатория',
        summary: 'Keeper listens',
        beat: 'signal',
        function: 'setup',
        characters: ['Keeper'],
        timeOfDay: 'NIGHT',
        environment: 'Lab',
        arcs: ['signal'],
        gags: [{ id: randomUUID(), text: 'A quiet joke', character: 'Keeper', beat: 'signal' }],
        skipReason: '',
        shots: [
          {
            id: randomUUID(),
            sceneId: scene,
            number: '2A-1',
            sourceNodeIds: [action],
            location: 'Лаборатория',
            camera: {
              size: 'wide',
              position: 'eye-level',
              composition: 'center',
              angle: 'front',
              movement: 'pan',
              lens: '35mm',
              montage: 'cut',
            },
            action: 'The keeper listens.',
            startMs: 0,
            durationMs: 5000,
            overlapMs: 0,
            sound: [
              {
                id: randomUUID(),
                kind: 'speech',
                track: 'dialogue',
                text: 'A signal',
                notes: 'soft',
                assetVersionId: null,
                startMs: 0,
                durationMs: 3000,
              },
            ],
            characters: ['Keeper'],
            beat: 'signal',
            comments: 'Комментарий',
          },
        ],
      },
      {
        id: scene2,
        number: '2B',
        title: 'Moon',
        summary: '',
        beat: '',
        function: 'transition',
        characters: [],
        timeOfDay: 'NIGHT',
        environment: 'Moon',
        arcs: [],
        gags: [],
        skipReason: 'Establishing scene intentionally omitted',
        shots: [],
      },
    ],
  };
  return {
    works,
    project,
    scope,
    source,
    nodes,
    document,
    director: new Director(works),
    scene,
    scene2,
  };
}
export async function verifyDirectorModel(pool: Pool, identity: IdentityService, actor: Actor) {
  assert.deepEqual(
    JSON.parse(readFileSync('docs/contracts/schemas/director/document.schema.json', 'utf8')),
    directorDocumentSchema,
  );
  const f = await directorFixture(pool, identity, actor),
    saved = await f.director.save(actor, f.scope, f.document, 0),
    loaded = await f.director.get(actor, f.scope, saved.id);
  assert.deepEqual(JSON.parse(JSON.stringify(loaded.document)), saved.document);
  assert.equal(loaded.document.scenes[0]!.number, '2A');
  assert.equal(loaded.document.scenes[0]!.shots[0]!.camera.movement, 'pan');
  const invalid = structuredClone(f.document);
  invalid.scenes[0]!.shots[0]!.sceneId = f.scene2;
  await assert.rejects(f.director.save(actor, f.scope, invalid, 1), /SHOT_SCOPE/);
  invalid.scenes[0]!.shots[0]!.sceneId = f.scene;
  invalid.scenes[0]!.shots[0]!.sourceNodeIds = [f.scene2];
  await assert.rejects(f.director.save(actor, f.scope, invalid, 1), /SOURCE_MAPPING/);
  const other = await directorFixture(pool, identity, actor);
  await assert.rejects(f.director.save(actor, f.scope, other.document, 1), /SCOPE/);
  const wrong = structuredClone(f.document);
  wrong.source.revisionId = other.source.id;
  await assert.rejects(f.director.save(actor, f.scope, wrong, 1), /REVISION_NOT_FOUND/);
  await assert.rejects(
    f.works.projects.run(actor, (c) =>
      c.query('UPDATE director_documents SET document=$2 WHERE id=$1', [saved.id, '{}']),
    ),
    /permission denied|immutable/,
  );
}
