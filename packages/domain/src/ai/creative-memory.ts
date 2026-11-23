import type { CreativeFormat, CreativeInput } from './creative.js';
import type { NativeContext } from './native.js';

export const serialRulesVersion = 'serial-1';
export const serialRules = [
  'Прошлое — только подтверждённые сведения выбранной ветки до текущей серии.',
  'Различать время события, порядок показа, знание зрителя и знание персонажа.',
  'Проверять местоположение, состояние, отношения, владение предметами и открытые линии.',
  'Ложь и предположение персонажа не являются фактами мира.',
  'Противоречие требует объяснения или решения редактора; реткон не переписывает источник.',
] as const;

export interface SerialTask {
  seriesId: string;
  branch: string;
  season: number;
  episode: number;
  storyTime: number;
}
export interface Refinement {
  requestId: string;
  workId: string;
  revisionId: string;
  feedback: string;
  selection?: { start: number; end: number };
}
export interface MemoryPayload {
  kind: 'state' | 'knowledge' | 'thread' | 'event' | 'lesson';
  subject: string;
  predicate: string;
  value: string;
  reason: string;
  format?: CreativeFormat;
  series?: SerialTask;
  time: number;
  mode: 'fact' | 'belief';
  source: { workId: string; revisionId: string; nodeId: string; quote: string; projectId?: string };
  before?: string;
  scope?: 'project' | 'company';
}
export interface MemoryEntry {
  id: string;
  version: number;
  status: 'proposed' | 'active' | 'rejected' | 'disabled';
  payload: MemoryPayload;
  stale?: boolean;
}
export interface CreativeContext {
  native?: NativeContext;
  version: 1;
  hash: string;
  rulesVersion: string;
  rules: readonly string[];
  entries: MemoryEntry[];
  refinement?: Refinement & { baseText: string };
}
/** Server-owned snapshot; never accepted as part of client preferences. */
export type CreativeGenerationInput = CreativeInput & { context?: CreativeContext };
export function creativeWireInput(input: CreativeGenerationInput): CreativeGenerationInput {
  if (!input.context?.native) return input;
  // The immutable source document stays server-side. Only chosen text is sent to the model.
  const { document: _document, ...native } = input.context.native;
  void _document;
  return { ...input, context: { ...input.context, native: { ...native, document: null } } };
}
export const serialPosition = (s: SerialTask) => s.season * 10000 + s.episode;
export function validateSerial(value: unknown): SerialTask {
  const s = value as SerialTask;
  if (
    !s ||
    typeof s !== 'object' ||
    Array.isArray(s) ||
    Object.keys(s).some(
      (k) => !['seriesId', 'branch', 'season', 'episode', 'storyTime'].includes(k),
    ) ||
    !/^[0-9a-f-]{36}$/i.test(s.seriesId) ||
    typeof s.branch !== 'string' ||
    !/^[\p{L}\p{N} _.-]{1,80}$/u.test(s.branch) ||
    !Number.isInteger(s.season) ||
    s.season < 1 ||
    s.season > 999 ||
    !Number.isInteger(s.episode) ||
    s.episode < 1 ||
    s.episode > 9999 ||
    !Number.isSafeInteger(s.storyTime)
  )
    throw new Error('SERIAL_TASK_INVALID');
  return s;
}
export function validateMemory(p: MemoryPayload) {
  if (
    !p ||
    !['state', 'knowledge', 'thread', 'event', 'lesson'].includes(p.kind) ||
    !['fact', 'belief'].includes(p.mode) ||
    !Number.isSafeInteger(p.time)
  )
    throw new Error('MEMORY_INVALID');
  if (
    Object.keys(p).some(
      (k) =>
        ![
          'kind',
          'subject',
          'predicate',
          'value',
          'reason',
          'format',
          'series',
          'time',
          'mode',
          'source',
          'before',
          'scope',
        ].includes(k),
    ) ||
    !p.source ||
    Object.keys(p.source).some(
      (k) => !['workId', 'revisionId', 'nodeId', 'quote', 'projectId'].includes(k),
    )
  )
    throw new Error('MEMORY_INVALID');
  for (const [text, max] of [
    [p.subject, 200],
    [p.predicate, 200],
    [p.value, 3000],
    [p.reason, 2000],
    [p.source?.quote, 4000],
    [p.source?.workId, 36],
    [p.source?.revisionId, 36],
    [p.source?.nodeId, 36],
  ] as const)
    if (typeof text !== 'string' || !text.trim() || text.length > max)
      throw new Error('MEMORY_INVALID');
  if (p.before !== undefined && (typeof p.before !== 'string' || p.before.length > 4000))
    throw new Error('MEMORY_INVALID');
  for (const id of [
    p.source.workId,
    p.source.revisionId,
    p.source.nodeId,
    ...(p.source.projectId ? [p.source.projectId] : []),
  ])
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
      throw new Error('MEMORY_INVALID');
  if (p.series) validateSerial(p.series);
  if (p.scope !== undefined && !['project', 'company'].includes(p.scope))
    throw new Error('MEMORY_INVALID');
}
/** Exact structured-state check. Prose interpretation remains an editorial check. */
export function memoryConflicts(entries: MemoryEntry[], proposed: MemoryPayload) {
  if (proposed.kind === 'lesson' || proposed.mode === 'belief') return [];
  return entries.filter(
    (e) =>
      !e.stale &&
      e.status === 'active' &&
      e.payload.mode === 'fact' &&
      e.payload.kind === proposed.kind &&
      e.payload.subject === proposed.subject &&
      e.payload.predicate === proposed.predicate &&
      e.payload.time === proposed.time &&
      e.payload.value !== proposed.value &&
      e.payload.series?.seriesId === proposed.series?.seriesId &&
      e.payload.series?.branch === proposed.series?.branch,
  );
}
export function applyRefinement(
  base: string,
  replacement: string,
  selection?: Refinement['selection'],
) {
  if (!replacement.trim() || replacement.length > 300000)
    throw new Error('REFINEMENT_TEXT_INVALID');
  if (!selection) return replacement;
  if (
    !Number.isInteger(selection.start) ||
    !Number.isInteger(selection.end) ||
    selection.start < 0 ||
    selection.end <= selection.start ||
    selection.end > base.length
  )
    throw new Error('REFINEMENT_SELECTION_INVALID');
  const result = base.slice(0, selection.start) + replacement + base.slice(selection.end);
  if (result.length > 300000) throw new Error('REFINEMENT_TEXT_INVALID');
  return result;
}
