import type { CreativeFormat, CreativeInput } from './creative.js';

export const nativeKinds = [
  'screenplay',
  'book',
  'director',
  'comic',
  'education',
  'narrative',
  'product',
  'coloring',
  'bible',
  'storyboard',
  'timeline',
  'layout',
  'teacher',
] as const;
export type NativeKind = (typeof nativeKinds)[number];
export interface NativeRef {
  kind: NativeKind;
  id: string;
  workId?: string;
  branchId?: string;
}
export interface NativeOperation {
  ref: NativeRef;
  expectedHash: string;
  paths: string[];
  feedback: string;
  familyKey?: string;
}
export interface NativeField {
  path: string;
  label: string;
  text: string;
}
export interface NativeContext {
  ref: NativeRef;
  familyKey: string;
  hash: string;
  document: unknown;
  fields: NativeField[];
  feedback: string;
}
export const nativeFormats: Record<NativeKind, CreativeFormat> = {
  screenplay: 'screenplay',
  book: 'book',
  director: 'director',
  comic: 'comic',
  education: 'education',
  narrative: 'interactive',
  product: 'product',
  coloring: 'visual_brief',
  bible: 'visual_brief',
  storyboard: 'storyboard',
  timeline: 'video_plan',
  layout: 'product',
  teacher: 'education',
};
export interface NativePreferences {
  locale: string;
  style: string;
  useExperience: boolean;
}
export function nativeInput(
  kind: NativeKind,
  feedback: string,
  p: NativePreferences,
): Partial<CreativeInput> {
  return {
    topic: feedback,
    formats: [nativeFormats[kind]],
    locale: p.locale,
    style: p.style,
    useExperience: p.useExperience,
  };
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validateNativeRef(ref: NativeRef) {
  if (
    !ref ||
    !nativeKinds.includes(ref.kind) ||
    !uuid.test(ref.id) ||
    Object.keys(ref).some((k) => !['kind', 'id', 'workId', 'branchId'].includes(k))
  )
    throw new Error('NATIVE_REFERENCE_INVALID');
  if (['screenplay', 'book', 'director'].includes(ref.kind)) {
    if (!ref.workId || !ref.branchId || !uuid.test(ref.workId) || !uuid.test(ref.branchId))
      throw new Error('NATIVE_REFERENCE_INVALID');
  } else if (ref.workId !== undefined || ref.branchId !== undefined)
    throw new Error('NATIVE_REFERENCE_INVALID');
}
// Each adapter exposes only authored text. IDs, references, enum values, variables,
// conditions, styles, coordinates, paths and timing can never be model patch targets.
const policies: Record<NativeKind, RegExp[]> = {
  screenplay: [/^\d+\/text$/, /^\d+\/data\/title$/],
  book: [/^\d+\/text$/, /^\d+\/data\/title$/, /^\d+\/data\/rows\/\d+\/\d+$/],
  director: [
    /^(title|episode|productionNotes)$/,
    /^scenes\/\d+\/(title|summary|beat|function|timeOfDay|environment|skipReason)$/,
    /^scenes\/\d+\/gags\/\d+\/(text|beat)$/,
    /^scenes\/\d+\/shots\/\d+\/(location|action|beat|comments)$/,
    /^scenes\/\d+\/shots\/\d+\/camera\/(size|position|composition|angle|movement|lens|montage)$/,
    /^scenes\/\d+\/shots\/\d+\/sound\/\d+\/(text|notes)$/,
  ],
  comic: [
    /^(title|series\/title)$/,
    /^issues\/\d+\/title$/,
    /^issues\/\d+\/chapters\/\d+\/title$/,
    /^issues\/\d+\/chapters\/\d+\/(pages|chunks)\/\d+\/panels\/\d+\/notes$/,
    /^languageLayers\/\d+\/objects\/\d+\/text$/,
  ],
  education: [
    /^(title|goal)$/,
    /^tasks\/\d+\/(title|prompt|goal)$/,
    /^tasks\/\d+\/choices\/\d+$/,
    /^tasks\/\d+\/rubric\/\d+\/criterion$/,
    /^tasks\/\d+\/illustrations\/\d+\/(alt|caption)$/,
  ],
  narrative: [/^title$/, /^nodes\/\d+\/(title|text)$/, /^edges\/\d+\/label$/],
  product: [/^title$/, /^objects\/\d+\/(text|alt)$/],
  coloring: [/^profile\/(instructions|character)$/, /^title$/, /^overlays\/\d+\/alt$/],
  bible: [
    /^(title|style)$/,
    /^forbidden\/\d+$/,
    /^characters\/\d+\/name$/,
    /^characters\/\d+\/(traits|forbidden)\/\d+$/,
    /^boards\/\d+\/title$/,
    /^boards\/\d+\/refs\/\d+\/alt$/,
  ],
  storyboard: [/^title$/, /^panels\/\d+\/(description|camera|location|vfx|notes)$/],
  layout: [/^title$/, /^masters\/\d+\/(name|header|footer)$/],
  teacher: [/^answers\/\d+\/(answer|explanation)$/],
  timeline: [
    /^(title|notes)$/,
    /^markers\/\d+\/text$/,
    /^tracks\/\d+\/clips\/\d+\/(caption|notes)$/,
  ],
};
const labels: Record<string, string> = {
  title: 'Название',
  text: 'Текст',
  nodes: 'Узлы',
  edges: 'Переходы',
  label: 'Подпись',
  scenes: 'Сцены',
  shots: 'Кадры',
  action: 'Действие',
  summary: 'Содержание',
  comments: 'Комментарии',
  notes: 'Заметки',
  data: 'Содержание',
  rows: 'Таблица',
  issues: 'Выпуски',
  chapters: 'Главы',
  pages: 'Страницы',
  panels: 'Панели',
  chunks: 'Ленты',
  languageLayers: 'Языки',
  objects: 'Объекты',
  tasks: 'Задания',
  prompt: 'Условие',
  goal: 'Цель',
  choices: 'Варианты',
  criterion: 'Критерий',
  rubric: 'Оценивание',
  illustrations: 'Иллюстрации',
  caption: 'Подпись',
  alt: 'Описание',
  boards: 'Подборки',
  characters: 'Персонажи',
  name: 'Имя',
  traits: 'Характеристики',
  forbidden: 'Ограничения',
  style: 'Стиль',
  description: 'Описание',
  camera: 'Камера',
  tracks: 'Дорожки',
  clips: 'Фрагменты',
  markers: 'Маркеры',
  productionNotes: 'Производственные заметки',
  episode: 'Эпизод',
  beat: 'Событие',
  sound: 'Звук',
  location: 'Место',
  refs: 'Референсы',
};
export function nativeFields(kind: NativeKind, document: unknown): NativeField[] {
  const fields: NativeField[] = [];
  function visit(value: unknown, path: string[], depth: number) {
    if (depth > 30) throw new Error('NATIVE_DOCUMENT_DEPTH');
    const key = path.join('/');
    if (typeof value === 'string') {
      if (
        policies[kind].some((r) => r.test(key)) &&
        !(
          kind === 'layout' &&
          key.startsWith('masters/') &&
          ((document as { spreads?: { locked: boolean }[] }).spreads ?? []).some((s) => s.locked)
        )
      )
        fields.push({
          path: '/' + key,
          label: path
            .map((p) => (/^\d+$/.test(p) ? String(Number(p) + 1) : (labels[p] ?? p)))
            .join(' · '),
          text: value,
        });
    } else if (Array.isArray(value))
      value.forEach((v, i) => visit(v, [...path, String(i)], depth + 1));
    else if (value && typeof value === 'object')
      for (const [k, v] of Object.entries(value)) visit(v, [...path, k], depth + 1);
  }
  visit(document, [], 0);
  if (fields.length > 10000) throw new Error('NATIVE_FIELD_LIMIT');
  return fields;
}
export function patchNative(
  kind: NativeKind,
  document: unknown,
  changes: { path: string; text: string }[],
  expectedPaths?: string[],
): unknown {
  const allowed = new Map(nativeFields(kind, document).map((f) => [f.path, f]));
  const seen = new Set<string>();
  if (
    !changes.length ||
    changes.length > 60 ||
    (expectedPaths &&
      (changes.length !== expectedPaths.length ||
        new Set(expectedPaths).size !== expectedPaths.length))
  )
    throw new Error('NATIVE_PATCH_INVALID');
  const next = structuredClone(document);
  for (const { path, text } of changes) {
    if (
      !allowed.has(path) ||
      seen.has(path) ||
      (expectedPaths && !expectedPaths.includes(path)) ||
      typeof text !== 'string' ||
      text.length > 50000
    )
      throw new Error('NATIVE_PATCH_INVALID');
    if (kind === 'layout' && /\/(header|footer)$/.test(path)) {
      const tokens = (s: string) => (s.match(/\{(?:page|pages)\}/g) ?? []).sort().join('|');
      if (tokens(allowed.get(path)!.text) !== tokens(text))
        throw new Error('NATIVE_TEMPLATE_TOKEN_CHANGED');
    }
    seen.add(path);
    const parts = path.slice(1).split('/');
    let cursor = next as Record<string, unknown>;
    for (const p of parts.slice(0, -1)) cursor = cursor[p] as Record<string, unknown>;
    cursor[parts.at(-1)!] = text;
  }
  return next;
}
