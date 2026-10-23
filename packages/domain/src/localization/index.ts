import { canonicalJson, contentHash } from '../works/index.js';
export const editionLocales = [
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
export function editionLocale(input: string): string {
  let locale: string | undefined;
  try {
    locale = Intl.getCanonicalLocales(input)[0];
  } catch {
    throw new Error('LOCALIZATION_LOCALE_INVALID');
  }
  if (!(editionLocales as readonly (string | undefined)[]).includes(locale))
    throw new Error('LOCALIZATION_LOCALE_UNSUPPORTED');
  return locale!;
}
export interface GlossaryTerm {
  source: string;
  target: string;
  forbidden: string[];
}
export function validateGlossary(terms: GlossaryTerm[]) {
  if (!Array.isArray(terms) || terms.length > 200) throw new Error('GLOSSARY_INVALID');
  for (const term of terms) {
    if (
      !term ||
      typeof term.source !== 'string' ||
      !term.source.trim() ||
      term.source.length > 200 ||
      typeof term.target !== 'string' ||
      !term.target.trim() ||
      term.target.length > 200 ||
      !Array.isArray(term.forbidden) ||
      term.forbidden.length > 30 ||
      term.forbidden.some((v) => typeof v !== 'string' || !v.trim() || v.length > 200)
    )
      throw new Error('GLOSSARY_INVALID');
  }
}
export function translationIssues(source: string, target: string, terms: GlossaryTerm[]) {
  const issues: string[] = [];
  if (typeof target !== 'string' || !target.trim() || target.length > 100000)
    issues.push('TARGET_TEXT_INVALID');
  for (const term of terms) {
    if (source.includes(term.source) && !target.includes(term.target))
      issues.push('TERM_REQUIRED:' + term.target);
    for (const forbidden of term.forbidden)
      if (target.includes(forbidden)) issues.push('TERM_FORBIDDEN:' + forbidden);
  }
  return issues;
}
export const localizedTextHash = (text: string) => contentHash(canonicalJson(text));
