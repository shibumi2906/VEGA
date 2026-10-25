/** Browser-safe contract for topic-led short video planning. No provider calls. */
export const shortFormLocales = [
  'en',
  'de',
  'fr',
  'es',
  'pt-BR',
  'tr',
  'id',
  'ar',
  'zh-Hans',
  'ja',
  'th',
  'vi',
  'ko',
  'hi',
  'it',
  'ru',
  'sw',
  'ha',
  'am',
] as const;
export interface ShortFormBrief {
  format: 'reels' | 'shorts' | 'tiktok';
  locale: string;
  durationSeconds: number;
  style: string;
  audience: string;
  goal: string;
  constraints: string;
}
export const shortFormDefaults: Readonly<ShortFormBrief> = Object.freeze({
  format: 'reels',
  locale: 'ru',
  durationSeconds: 30,
  style: 'Понятный разговорный, без сенсационных утверждений',
  audience: 'Широкая аудитория без специальных знаний',
  goal: 'Объяснить тему и дать полезный вывод',
  constraints: 'Один ведущий, съёмка на телефон',
});
export const shortFormBriefSchema = {
  type: 'object',
  properties: {
    format: { enum: ['reels', 'shorts', 'tiktok'] },
    locale: { type: 'string', enum: [...shortFormLocales] },
    durationSeconds: { type: 'integer', minimum: 5, maximum: 180 },
    ...Object.fromEntries(
      ['style', 'audience', 'goal', 'constraints'].map((key) => [
        key,
        { type: 'string', minLength: 1, maxLength: 2000 },
      ]),
    ),
  },
  additionalProperties: false,
} as const;
export function normalizeShortFormBrief(input: unknown): ShortFormBrief {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('SHORT_FORM_BRIEF_INVALID');
  const values = input as Record<string, unknown>;
  if (Object.keys(values).some((key) => !Object.hasOwn(shortFormDefaults, key)))
    throw new Error('SHORT_FORM_BRIEF_INVALID');
  const brief = { ...shortFormDefaults, ...values } as ShortFormBrief;
  if (
    !['reels', 'shorts', 'tiktok'].includes(brief.format) ||
    !(shortFormLocales as readonly string[]).includes(brief.locale) ||
    !Number.isInteger(brief.durationSeconds) ||
    brief.durationSeconds < 5 ||
    brief.durationSeconds > 180
  )
    throw new Error('SHORT_FORM_BRIEF_INVALID');
  for (const key of ['style', 'audience', 'goal', 'constraints'] as const) {
    if (typeof brief[key] !== 'string' || !brief[key].trim() || brief[key].length > 2000)
      throw new Error('SHORT_FORM_BRIEF_INVALID');
    brief[key] = brief[key].trim();
  }
  return brief;
}
export interface ShortFormPlan {
  brief: ShortFormBrief;
  research: {
    status: 'not_run';
    userAssertions: string[];
    sources: [];
    instruction: string;
  };
  beats: {
    role: 'hook' | 'explanation' | 'closing';
    heading: string;
    startSeconds: number;
    endSeconds: number;
    targetWords: number;
    deliverables: string[];
  }[];
}
export function planShortForm(topic: string, input: unknown): ShortFormPlan {
  if (typeof topic !== 'string' || !topic.trim() || topic.length > 100000)
    throw new Error('SHORT_FORM_TOPIC_REQUIRED');
  const brief = normalizeShortFormBrief(input);
  const hookEnd = Math.max(1, Math.round(brief.durationSeconds * 0.15));
  const closingStart = Math.max(hookEnd + 1, Math.round(brief.durationSeconds * 0.8));
  const ranges = [
    [0, hookEnd],
    [hookEnd, closingStart],
    [closingStart, brief.durationSeconds],
  ];
  const roles = ['hook', 'explanation', 'closing'] as const;
  const headings = [
    'Хук: привлечь внимание к теме',
    'Суть: объяснить главное',
    'Финал: вывод и следующее действие',
  ];
  return {
    brief,
    research: {
      status: 'not_run',
      userAssertions: [topic.trim()],
      sources: [],
      instruction:
        'Проверить актуальность цифр и утверждений по первичным источникам. Указать ссылки и дату проверки. Отделить подтверждённое от неизвестного; не выводить масштаб угрозы из доли рынка. Поиск ещё не выполнен.',
    },
    beats: ranges.map(([start, end], i) => ({
      role: roles[i]!,
      heading: headings[i]!,
      startSeconds: start!,
      endSeconds: end!,
      // Rough speaking budget only; actual duration needs a read-through in the selected language.
      targetWords: Math.max(1, Math.round((end! - start!) * 2.5)),
      deliverables: ['Текст ведущего', 'Действие в кадре', 'Текст на экране'],
    })),
  };
}
