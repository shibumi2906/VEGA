import ruUi from './locales/ru.json' with { type: 'json' };
/** Original content languages; edition variants and operator coverage are decided in OPEN-09. */
export const contentLanguages = [
  'en',
  'de',
  'fr',
  'es',
  'pt',
  'tr',
  'id',
  'ar',
  'zh',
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
export type ContentLanguage = (typeof contentLanguages)[number];
export type LocaleLayer = 'ui' | 'content' | 'edition' | 'metadata';
export type LocaleSelection = Record<LocaleLayer, string>;
export const localePolicy = {
  decision: 'OPEN-09',
  status: 'decided',
  technicalUiBase: 'ru',
  uiCoverage: ['ru'],
  notificationCoverage: ['ru'],
  metadataCoverage: contentLanguages.map((language) =>
    language === 'pt' ? 'pt-BR' : language === 'zh' ? 'zh-Hans' : language,
  ),
  portugueseVariant: 'pt-BR',
  chineseVariant: 'zh-Hans',
} as const;

/** Accept language tags only; reject Intl locale extensions/private configuration here. */
export function canonicalLocale(value: string): string {
  if (typeof value !== 'string' || !/^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(value))
    throw new Error('INVALID_LOCALE');
  try {
    const [tag] = Intl.getCanonicalLocales(value);
    if (!tag || /-(?:u|t|x)-/i.test(tag)) throw new Error('INVALID_LOCALE');
    return tag;
  } catch {
    throw new Error('INVALID_LOCALE');
  }
}
export function contentLanguage(value: string): ContentLanguage {
  const tag = canonicalLocale(value);
  const language = new Intl.Locale(tag).language;
  if (!(contentLanguages as readonly string[]).includes(language))
    throw new Error('UNSUPPORTED_CONTENT_LANGUAGE');
  return language as ContentLanguage;
}
export function localeSelection(value: LocaleSelection): LocaleSelection {
  const result = {} as LocaleSelection;
  for (const layer of ['ui', 'content', 'edition', 'metadata'] as const)
    result[layer] = canonicalLocale(value[layer]);
  contentLanguage(result.content);
  contentLanguage(result.edition);
  return result;
}
export function localeDirection(value: string): 'ltr' | 'rtl' {
  return ['ar', 'he', 'fa', 'ur'].includes(new Intl.Locale(canonicalLocale(value)).language)
    ? 'rtl'
    : 'ltr';
}
/** A technical seed, not a claim that the legacy interface has been translated. */
export const technicalRussian = {
  'app.loading': 'Загрузка VEGA…',
  'locale.fallback': 'Показан резервный перевод',
  'locale.missing': 'Перевод отсутствует',
  'state.queued': 'В очереди',
  'state.policy_check': 'Проверка прав',
  'state.running': 'Выполняется',
  'state.waiting_external': 'Ожидание внешнего ответа',
  'state.validating': 'Проверка результата',
  'state.completed': 'Готово',
  'state.waiting_user': 'Требуется решение',
  'state.retry_wait': 'Ожидает повтора',
  'state.cancel_requested': 'Отмена запрошена',
  'state.cancelled': 'Отменено',
  'state.failed': 'Ошибка',
  'state.reconciliation_required': 'Требуется сверка',
  'state.pending': 'Ожидает решения',
  'state.accepted': 'Принято',
  'state.rejected': 'Отклонено',
  'state.machine': 'Машинный черновик',
  'state.review': 'На проверке',
  'state.clean': 'Проверен',
  'state.scanning': 'Проверяется',
  'state.quarantined': 'Изолирован',
  'state.active': 'Активен',
} as const;
export function stateLabel(state: string) {
  const key = 'state.' + state;
  return Object.hasOwn(technicalRussian, key)
    ? message(key as keyof typeof technicalRussian, 'ru', undefined, pseudoUi).text
    : 'Состояние: ' + state;
}
export function operatorError(error: unknown) {
  return 'Не удалось выполнить действие. ' + String(error).replace(/^Error:\s*/, '');
}
export type MessageKey = keyof typeof technicalRussian | keyof typeof ruUi;
export const russianCatalog = { ...ruUi, ...technicalRussian };
let pseudoUi = false;
export function configurePseudoUi(enabled: boolean) {
  pseudoUi = enabled;
}
export function ui(key: keyof typeof ruUi): string {
  return pseudoUi ? pseudoLocalize(ruUi[key]) : ruUi[key];
}
export type Catalog = Partial<Record<MessageKey, string>>;
export interface ResolvedMessage {
  key: MessageKey;
  text: string;
  requestedLocale: string;
  resolvedLocale: string;
  fallback: boolean;
  missing: boolean;
}
export function pseudoLocalize(text: string): string {
  return '⟦' + text.replace(/[^\s]/gu, '$&~') + '⟧';
}
export function message(
  key: MessageKey,
  requested: string,
  catalogs: Readonly<Record<string, Catalog>> = { ru: russianCatalog },
  pseudo = false,
): ResolvedMessage {
  const requestedLocale = canonicalLocale(requested);
  const own = catalogs[requestedLocale]?.[key];
  const base = catalogs.ru?.[key];
  const missing = own === undefined && base === undefined;
  const text = own ?? base ?? `[${key}]`;
  return {
    key,
    text: pseudo ? pseudoLocalize(text) : text,
    requestedLocale,
    resolvedLocale: own !== undefined ? requestedLocale : missing ? 'und' : 'ru',
    fallback: own === undefined,
    missing,
  };
}
