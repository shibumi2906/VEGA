export const entityKinds = ['character', 'location', 'object', 'organization', 'rule'] as const;
export type EntityKind = (typeof entityKinds)[number];
export interface StoryTime {
  calendar: string;
  unit: 'year' | 'day';
  from: number;
  to: number | null;
}
export type FactValue =
  | { type: 'string'; value: string }
  | { type: 'number'; value: number }
  | { type: 'boolean'; value: boolean }
  | { type: 'entity'; value: string };
export interface FactSource {
  kind: 'seed' | 'assumption' | 'revision' | 'user';
  id: string;
  workId?: string;
  locator?: string;
}
export interface FactInput {
  branchId: string;
  subjectVersionId: string;
  predicate: string;
  value: FactValue;
  time: StoryTime;
  sources: FactSource[];
  factId?: string;
  expectedVersion?: number;
}
export function validateFact(f: FactInput) {
  if (
    !f ||
    !/^[-a-z_][a-z0-9_.-]{0,79}$/.test(f.predicate) ||
    !f.value ||
    !['string', 'number', 'boolean', 'entity'].includes(f.value.type) ||
    !f.time ||
    !['year', 'day'].includes(f.time.unit) ||
    typeof f.time.calendar !== 'string' ||
    !f.time.calendar.trim() ||
    f.time.calendar.length > 100 ||
    !Number.isSafeInteger(f.time.from) ||
    (f.time.to !== null && (!Number.isSafeInteger(f.time.to) || f.time.to <= f.time.from)) ||
    !Array.isArray(f.sources) ||
    !f.sources.length ||
    f.sources.length > 50
  )
    throw new Error('FACT_INVALID');
  const v = f.value;
  if (
    (v.type === 'number' && !Number.isFinite(v.value)) ||
    (v.type === 'boolean' && typeof v.value !== 'boolean') ||
    (['entity', 'string'].includes(v.type) &&
      (typeof v.value !== 'string' || !v.value || v.value.length > 10000))
  )
    throw new Error('FACT_VALUE_INVALID');
  for (const s of f.sources)
    if (
      !['seed', 'assumption', 'revision', 'user'].includes(s.kind) ||
      !s.id ||
      (s.locator?.length ?? 0) > 500
    )
      throw new Error('FACT_SOURCE_INVALID');
}
