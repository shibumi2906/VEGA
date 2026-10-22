import type { SnapshotNode } from '../works/index.js';
export interface CameraCue {
  size: string;
  position: string;
  composition: string;
  angle: string;
  movement: string;
  lens: string;
  montage: string;
}
export interface SoundCue {
  id: string;
  kind: 'speech' | 'music' | 'fx';
  track: string;
  text: string;
  notes: string;
  assetVersionId: string | null;
  startMs: number;
  durationMs: number;
}
export interface DirectorShot {
  id: string;
  sceneId: string;
  number: string;
  sourceNodeIds: string[];
  location: string;
  camera: CameraCue;
  action: string;
  startMs: number;
  durationMs: number;
  overlapMs: number;
  sound: SoundCue[];
  characters: string[];
  beat: string;
  comments: string;
}
export interface DirectorScene {
  id: string;
  number: string;
  title: string;
  summary: string;
  beat: string;
  function: string;
  characters: string[];
  timeOfDay: string;
  environment: string;
  arcs: string[];
  gags: { id: string; text: string; character: string; beat: string }[];
  skipReason: string;
  shots: DirectorShot[];
}
export interface DirectorDocument {
  schemaVersion: 1;
  revisionId: string;
  source: {
    organizationId: string;
    projectId: string;
    workId: string;
    branchId: string;
    revisionId: string;
    hash: string;
  };
  title: string;
  episode: string;
  targetMs: number;
  transitionProfile: 'cuts' | 'overlap';
  productionNotes: string;
  scenes: DirectorScene[];
}
const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function exact(value: object, keys: string[]) {
  if (Object.keys(value).sort().join('|') !== [...keys].sort().join('|'))
    throw new Error('DIRECTOR_SCHEMA_INVALID');
}
function strings(values: string[]) {
  if (
    !Array.isArray(values) ||
    values.length > 1000 ||
    values.some(
      (v) =>
        typeof v !== 'string' ||
        v.length > 10000 ||
        Array.from(v).some((c) => {
          const n = c.codePointAt(0)!;
          return (
            (n < 32 && ![9, 10, 13].includes(n)) ||
            (n >= 0xd800 && n <= 0xdfff) ||
            n === 0xfffe ||
            n === 0xffff
          );
        }),
    )
  )
    throw new Error('DIRECTOR_SCHEMA_INVALID');
}
function integer(value: number, min = 0) {
  if (!Number.isSafeInteger(value) || value < min || value > 86400000)
    throw new Error('DIRECTOR_TIME_INVALID');
}
export function validateDirector(d: DirectorDocument, nodes: SnapshotNode[]) {
  exact(d, [
    'schemaVersion',
    'revisionId',
    'source',
    'title',
    'episode',
    'targetMs',
    'transitionProfile',
    'productionNotes',
    'scenes',
  ]);
  exact(d.source, ['organizationId', 'projectId', 'workId', 'branchId', 'revisionId', 'hash']);
  if (
    d.schemaVersion !== 1 ||
    !idPattern.test(d.revisionId) ||
    !['cuts', 'overlap'].includes(d.transitionProfile) ||
    !Array.isArray(d.scenes) ||
    d.scenes.length > 1000
  )
    throw new Error('DIRECTOR_SCHEMA_INVALID');
  if (
    Object.entries(d.source).some(([k, v]) =>
      k === 'hash' ? !/^[a-f0-9]{64}$/.test(v) : !idPattern.test(v),
    )
  )
    throw new Error('DIRECTOR_SCOPE_INVALID');
  strings([d.title, d.episode, d.productionNotes]);
  integer(d.targetMs);
  const sourceScenes = nodes.filter((n) => n.kind === 'scene'),
    seen = new Set<string>();
  if (
    new Set(d.scenes.map((s) => s.id)).size !== d.scenes.length ||
    sourceScenes.length !== d.scenes.length
  )
    throw new Error('DIRECTOR_SCENE_COVERAGE');
  function belongs(nodeId: string, sceneId: string) {
    let n = nodes.find((n) => n.id === nodeId);
    const visited = new Set<string>();
    while (n) {
      if (n.id === sceneId) return true;
      if (n.kind === 'scene') return false;
      if (visited.has(n.id)) break;
      visited.add(n.id);
      n = nodes.find((x) => x.id === n!.parentId);
    }
    return false;
  }
  for (const s of d.scenes) {
    exact(s, [
      'id',
      'number',
      'title',
      'summary',
      'beat',
      'function',
      'characters',
      'timeOfDay',
      'environment',
      'arcs',
      'gags',
      'skipReason',
      'shots',
    ]);
    if (
      !sourceScenes.some((n) => n.id === s.id) ||
      !Array.isArray(s.shots) ||
      s.shots.length > 1000 ||
      !Array.isArray(s.gags) ||
      s.gags.length > 1000
    )
      throw new Error('DIRECTOR_SCENE_INVALID');
    strings([
      s.number,
      s.title,
      s.summary,
      s.beat,
      s.function,
      s.timeOfDay,
      s.environment,
      s.skipReason,
    ]);
    strings(s.characters);
    strings(s.arcs);
    if (!s.shots.length && !s.skipReason.trim()) throw new Error('DIRECTOR_SCENE_EMPTY');
    for (const g of s.gags) {
      exact(g, ['id', 'text', 'character', 'beat']);
      if (!idPattern.test(g.id) || seen.has(g.id)) throw new Error('DIRECTOR_ID_INVALID');
      seen.add(g.id);
      strings([g.text, g.character, g.beat]);
    }
    for (const shot of s.shots) {
      exact(shot, [
        'id',
        'sceneId',
        'number',
        'sourceNodeIds',
        'location',
        'camera',
        'action',
        'startMs',
        'durationMs',
        'overlapMs',
        'sound',
        'characters',
        'beat',
        'comments',
      ]);
      if (!idPattern.test(shot.id) || seen.has(shot.id) || shot.sceneId !== s.id)
        throw new Error('DIRECTOR_SHOT_SCOPE_INVALID');
      seen.add(shot.id);
      strings(shot.sourceNodeIds);
      if (!shot.sourceNodeIds.length || shot.sourceNodeIds.some((id) => !belongs(id, s.id)))
        throw new Error('DIRECTOR_SOURCE_MAPPING_INVALID');
      strings([shot.number, shot.location, shot.action, shot.beat, shot.comments]);
      strings(shot.characters);
      exact(shot.camera, [
        'size',
        'position',
        'composition',
        'angle',
        'movement',
        'lens',
        'montage',
      ]);
      strings(Object.values(shot.camera));
      integer(shot.startMs);
      integer(shot.durationMs, 1);
      integer(shot.overlapMs);
      if (!Array.isArray(shot.sound) || shot.sound.length > 1000)
        throw new Error('DIRECTOR_SOUND_INVALID');
      for (const cue of shot.sound) {
        exact(cue, [
          'id',
          'kind',
          'track',
          'text',
          'notes',
          'assetVersionId',
          'startMs',
          'durationMs',
        ]);
        if (
          !idPattern.test(cue.id) ||
          seen.has(cue.id) ||
          !['speech', 'music', 'fx'].includes(cue.kind)
        )
          throw new Error('DIRECTOR_SOUND_INVALID');
        seen.add(cue.id);
        strings([cue.track, cue.text, cue.notes]);
        if (cue.assetVersionId !== null && !idPattern.test(cue.assetVersionId))
          throw new Error('DIRECTOR_ASSET_INVALID');
        integer(cue.startMs);
        integer(cue.durationMs, 1);
        if (cue.startMs + cue.durationMs > shot.durationMs)
          throw new Error('DIRECTOR_SOUND_OUTSIDE_SHOT');
      }
    }
  }
  return d;
}
