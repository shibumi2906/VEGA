import { shortFormLocales } from './short-form.js';

export const creativeFormats = [
  {
    id: 'short_video',
    title: 'Короткий ролик',
    description: 'Reels, Shorts или TikTok: речь, кадры, титры',
    studio: 'text',
  },
  { id: 'screenplay', title: 'Сценарий', description: 'Сцены, действия и диалоги', studio: 'text' },
  {
    id: 'director',
    title: 'Режиссёрский план',
    description: 'Кадры, хронометраж, камера и звук',
    studio: 'director',
  },
  { id: 'book', title: 'Книга', description: 'План произведения и первая глава', studio: 'books' },
  {
    id: 'comic',
    title: 'Комикс',
    description: 'Страницы, панели, действия и реплики',
    studio: 'comics',
  },
  {
    id: 'storyboard',
    title: 'Раскадровка',
    description: 'Описание кадров и визуальных переходов',
    studio: 'storyboard',
  },
  {
    id: 'education',
    title: 'Учебный материал',
    description: 'Объяснение, задания и отдельные ответы',
    studio: 'education',
  },
  {
    id: 'interactive',
    title: 'Интерактивная история',
    description: 'Узлы, выборы, условия и окончания',
    studio: 'interactive',
  },
  {
    id: 'visual_brief',
    title: 'Визуальная концепция',
    description: 'Персонажи, стиль и задания на изображения',
    studio: 'visual',
  },
  {
    id: 'audio_script',
    title: 'Аудиоматериал',
    description: 'Текст озвучки, паузы, музыка и звуковые подсказки',
    studio: 'media',
  },
  {
    id: 'video_plan',
    title: 'Видеоматериал',
    description: 'Монтажный план, звук и субтитры',
    studio: 'media',
  },
  {
    id: 'product',
    title: 'Производный продукт',
    description: 'Концепция, состав и требования к выпуску',
    studio: 'products',
  },
] as const;
export type CreativeFormat = (typeof creativeFormats)[number]['id'];
export interface CreativeInput {
  topic: string;
  formats: CreativeFormat[];
  locale: string;
  style: string;
  audience: string;
  goal: string;
  durationSeconds: number;
  sourceText: string;
  formatRequirements?: Partial<Record<CreativeFormat, string>>;
}
export const creativeDefaults = {
  locale: 'ru',
  style: 'Понятно и живо, без лишней воды',
  audience: 'Широкая аудитория',
  goal: 'Раскрыть тему и дать законченный результат',
  durationSeconds: 30,
  sourceText: '',
} as const;
export function normalizeCreativeInput(value: unknown): CreativeInput {
  const fail = () => {
    throw new Error('CREATIVE_INPUT_INVALID');
  };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail();
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).some(
      (key) =>
        !['topic', 'formats', 'formatRequirements', ...Object.keys(creativeDefaults)].includes(key),
    )
  )
    return fail();
  const result = { ...creativeDefaults, ...input } as CreativeInput;
  if (
    typeof result.topic !== 'string' ||
    !result.topic.trim() ||
    result.topic.length > 20000 ||
    !Array.isArray(result.formats) ||
    !result.formats.length ||
    result.formats.length > 6 ||
    new Set(result.formats).size !== result.formats.length ||
    result.formats.some((id) => !creativeFormats.some((f) => f.id === id)) ||
    !(shortFormLocales as readonly string[]).includes(result.locale) ||
    !Number.isInteger(result.durationSeconds) ||
    result.durationSeconds < 5 ||
    result.durationSeconds > 3600 ||
    typeof result.sourceText !== 'string' ||
    result.sourceText.length > 50000
  )
    return fail();
  for (const key of ['style', 'audience', 'goal'] as const) {
    if (typeof result[key] !== 'string' || !result[key].trim() || result[key].length > 2000)
      return fail();
    result[key] = result[key].trim();
  }
  if (input.formatRequirements !== undefined) {
    if (
      !input.formatRequirements ||
      typeof input.formatRequirements !== 'object' ||
      Array.isArray(input.formatRequirements)
    )
      return fail();
    const requirements: Partial<Record<CreativeFormat, string>> = {};
    for (const [format, answer] of Object.entries(input.formatRequirements)) {
      if (
        !result.formats.includes(format as CreativeFormat) ||
        typeof answer !== 'string' ||
        !answer.trim() ||
        answer.length > 2000
      )
        return fail();
      requirements[format as CreativeFormat] = answer.trim();
    }
    result.formatRequirements = requirements;
  }
  result.topic = result.topic.trim();
  return result;
}
export interface CreativeArtifact {
  format: CreativeFormat;
  title: string;
  summary: string;
  sections: { heading: string; body: string }[];
  assumptions: string[];
  factChecks: { claim: string; note: string }[];
}
const string = { type: 'string' };
export const creativeOutputSchema = {
  type: 'object',
  required: ['artifacts'],
  additionalProperties: false,
  properties: {
    artifacts: {
      type: 'array',
      items: {
        type: 'object',
        required: ['format', 'title', 'summary', 'sections', 'assumptions', 'factChecks'],
        additionalProperties: false,
        properties: {
          format: { type: 'string', enum: creativeFormats.map((f) => f.id) },
          title: string,
          summary: string,
          sections: {
            type: 'array',
            items: {
              type: 'object',
              required: ['heading', 'body'],
              additionalProperties: false,
              properties: { heading: string, body: string },
            },
          },
          assumptions: { type: 'array', items: string },
          factChecks: {
            type: 'array',
            items: {
              type: 'object',
              required: ['claim', 'note'],
              additionalProperties: false,
              properties: { claim: string, note: string },
            },
          },
        },
      },
    },
  },
} as const;
export function validateCreativeOutput(
  value: unknown,
  formats: CreativeFormat[],
): CreativeArtifact[] {
  const fail = () => {
    throw new Error('CREATIVE_OUTPUT_INVALID');
  };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail();
  const list = (value as { artifacts?: unknown }).artifacts;
  if (!Array.isArray(list) || list.length !== formats.length) return fail();
  const text = (v: unknown, max: number) => typeof v === 'string' && !!v.trim() && v.length <= max;
  const seen = new Set<string>();
  for (const a of list) {
    if (
      !a ||
      !formats.includes(a.format) ||
      seen.has(a.format) ||
      !text(a.title, 200) ||
      !text(a.summary, 4000) ||
      !Array.isArray(a.sections) ||
      !a.sections.length ||
      a.sections.length > 60 ||
      a.sections.some(
        (s: { heading: unknown; body: unknown }) =>
          !s || !text(s.heading, 300) || !text(s.body, 50000),
      ) ||
      !Array.isArray(a.assumptions) ||
      a.assumptions.length > 50 ||
      a.assumptions.some((s: unknown) => !text(s, 4000)) ||
      !Array.isArray(a.factChecks) ||
      a.factChecks.length > 50 ||
      a.factChecks.some(
        (s: { claim: unknown; note: unknown }) => !s || !text(s.claim, 4000) || !text(s.note, 4000),
      )
    )
      return fail();
    seen.add(a.format);
  }
  if (JSON.stringify(list).length > 300000) return fail();
  return list as CreativeArtifact[];
}
export function creativeMarkdown(a: CreativeArtifact): string {
  return [
    '# ' + a.title,
    a.summary,
    ...a.sections.flatMap((s) => ['## ' + s.heading, s.body]),
    ...(a.assumptions.length
      ? ['## Принятые допущения', ...a.assumptions.map((s) => '- ' + s)]
      : []),
    ...(a.factChecks.length
      ? ['## Требует проверки', ...a.factChecks.map((s) => '- ' + s.claim + ': ' + s.note)]
      : []),
  ].join('\n\n');
}
