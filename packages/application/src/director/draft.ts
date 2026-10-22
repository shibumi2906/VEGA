import { randomUUID } from 'node:crypto';
import type { DirectorDocument, SnapshotNode, DirectorShot } from '@vega/domain';
export function draftShot(
  sceneId: string,
  number: string,
  sourceNodeIds: string[],
  action: string,
  startMs = 0,
): DirectorShot {
  return {
    id: randomUUID(),
    sceneId,
    number,
    sourceNodeIds,
    location: '',
    camera: {
      size: '',
      position: '',
      composition: '',
      angle: '',
      movement: '',
      lens: '',
      montage: '',
    },
    action,
    startMs,
    durationMs: 5000,
    overlapMs: 0,
    sound: [],
    characters: [],
    beat: '',
    comments: '',
  };
}
export function directorDraft(
  source: DirectorDocument['source'],
  nodes: SnapshotNode[],
): DirectorDocument {
  let startMs = 0;
  const scenes = nodes
    .filter((n) => n.kind === 'scene')
    .sort((a, b) => a.position - b.position)
    .map((s, i) => {
      const body = nodes.filter((n) => n.parentId === s.id),
        number = String(s.data.sceneNumber ?? i + 1),
        shot = draftShot(
          s.id,
          number + '-1',
          body.length ? body.map((n) => n.id) : [s.id],
          body.map((n) => n.text ?? '').join('\n'),
          startMs,
        );
      startMs += shot.durationMs;
      return {
        id: s.id,
        number,
        title: s.text ?? '',
        summary: '',
        beat: '',
        function: '',
        characters: [],
        timeOfDay: '',
        environment: '',
        arcs: [],
        gags: [],
        skipReason: '',
        shots: [shot],
      };
    });
  return {
    schemaVersion: 1,
    revisionId: randomUUID(),
    source,
    title: 'Режиссёрский сценарий',
    episode: '1',
    targetMs: 0,
    transitionProfile: 'cuts',
    productionNotes: '',
    scenes,
  };
}
