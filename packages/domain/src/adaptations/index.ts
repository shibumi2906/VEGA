import { canonicalJson } from '../works/index.js';
export type VersionRef =
  | {
      kind: 'revision';
      projectId: string;
      workId: string;
      branchId: string;
      revisionId: string;
      nodeId: string;
    }
  | {
      kind: 'director';
      projectId: string;
      workId: string;
      branchId: string;
      revisionId: string;
      fragmentId: string;
    }
  | { kind: 'canon'; projectId: string; versionId: string }
  | { kind: 'ai_job'; projectId: string; jobId: string };
export const adaptationFormats = [
  'film',
  'series',
  'vertical',
  'shorts',
  'book',
  'comic',
  'manhwa',
  'coloring',
  'education',
  'storyboard',
  'animatic',
  'animation',
  'video',
  'game',
] as const;
export interface FormatProfile {
  schemaVersion: 1;
  format: (typeof adaptationFormats)[number];
  audience: string;
  locale: string;
  constraints: string[];
  style: string;
}
export interface CreativeMandate {
  schemaVersion: 1;
  sources: VersionRef[];
  required: string[];
  forbidden: string[];
  allowedChanges: string[];
  strict: boolean;
  checkpoints: string[];
  knownFacts: string[];
}
export function refKey(ref: VersionRef) {
  return canonicalJson(ref);
}
const uuid = (s: unknown) =>
  typeof s === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);
export function validateRef(ref: VersionRef) {
  const keys = {
    revision: ['kind', 'projectId', 'workId', 'branchId', 'revisionId', 'nodeId'],
    director: ['kind', 'projectId', 'workId', 'branchId', 'revisionId', 'fragmentId'],
    canon: ['kind', 'projectId', 'versionId'],
    ai_job: ['kind', 'projectId', 'jobId'],
  }[ref.kind];
  if (
    !keys ||
    Object.keys(ref).sort().join('|') !== keys.sort().join('|') ||
    Object.entries(ref).some(([k, v]) => k !== 'kind' && !uuid(v))
  )
    throw new Error('ADAPTATION_EXACT_REF_REQUIRED');
}
function stringList(values: string[]) {
  if (
    !Array.isArray(values) ||
    values.length > 1000 ||
    values.some((v) => typeof v !== 'string' || !v.trim() || v.length > 10000)
  )
    throw new Error('ADAPTATION_PROFILE_INVALID');
}
export function validateProfile(p: FormatProfile, m: CreativeMandate) {
  if (
    Object.keys(p).sort().join('|') !==
      ['schemaVersion', 'format', 'audience', 'locale', 'constraints', 'style'].sort().join('|') ||
    Object.keys(m).sort().join('|') !==
      [
        'schemaVersion',
        'sources',
        'required',
        'forbidden',
        'allowedChanges',
        'strict',
        'checkpoints',
        'knownFacts',
      ]
        .sort()
        .join('|')
  )
    throw new Error('ADAPTATION_PROFILE_INVALID');
  if (
    p.schemaVersion !== 1 ||
    m.schemaVersion !== 1 ||
    !adaptationFormats.includes(p.format) ||
    typeof m.strict !== 'boolean' ||
    !p.audience?.trim() ||
    p.audience.length > 1000 ||
    !p.locale?.trim() ||
    p.locale.length > 100 ||
    typeof p.style !== 'string' ||
    p.style.length > 10000 ||
    !Array.isArray(m.sources) ||
    !m.sources.length ||
    m.sources.length > 100
  )
    throw new Error('ADAPTATION_PROFILE_INVALID');
  for (const list of [
    p.constraints,
    m.required,
    m.forbidden,
    m.allowedChanges,
    m.checkpoints,
    m.knownFacts,
  ])
    stringList(list);
  m.sources.forEach(validateRef);
  if (
    new Set(m.sources.map(refKey)).size !== m.sources.length ||
    m.required.some((v) => m.forbidden.includes(v))
  )
    throw new Error('ADAPTATION_MANDATE_CONFLICT');
}
export function mandateIssues(
  m: CreativeMandate,
  proposal: { text: string; facts: string[]; confirmedCheckpoints: string[] },
) {
  stringList(proposal.facts);
  stringList(proposal.confirmedCheckpoints);
  return [
    ...m.required
      .filter((x) => !proposal.text.includes(x))
      .map((detail) => ({ code: 'required_missing', detail })),
    ...m.forbidden
      .filter((x) => proposal.text.includes(x))
      .map((detail) => ({ code: 'forbidden_present', detail })),
    ...(m.strict
      ? proposal.facts
          .filter((f) => !m.knownFacts.includes(f))
          .map((detail) => ({ code: 'new_fact_proposed', detail }))
      : []),
    ...(m.strict
      ? m.checkpoints
          .filter((x) => !proposal.confirmedCheckpoints.includes(x))
          .map((detail) => ({ code: 'checkpoint_required', detail }))
      : []),
  ];
}
