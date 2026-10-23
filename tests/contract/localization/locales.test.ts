import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalLocale,
  contentLanguages,
  contentLanguage,
  localeSelection,
  localeDirection,
  localePolicy,
  message,
  pseudoLocalize,
} from '../../../packages/i18n/src/index.js';
test('122 preparation: independent locales, validation, explicit fallback and pseudo expansion', () => {
  assert.equal(contentLanguages.length, 19);
  assert.equal(new Set(contentLanguages).size, 19);
  assert.ok(!(contentLanguages as readonly string[]).includes('he'));
  assert.equal(localePolicy.status, 'decided');
  assert.deepEqual(localePolicy.uiCoverage, ['ru']);
  assert.equal(localePolicy.metadataCoverage.length, 19);
  assert.equal(localePolicy.portugueseVariant, 'pt-BR');
  assert.equal(localePolicy.chineseVariant, 'zh-Hans');
  assert.equal(canonicalLocale('pt-br'), 'pt-BR');
  assert.equal(canonicalLocale('zh-hant'), 'zh-Hant');
  for (const invalid of [
    'en_US',
    '',
    ' en',
    'x-private',
    'not-a-locale',
    'en-u-ca-gregory',
    '../ru',
  ])
    assert.throws(() => canonicalLocale(invalid), /INVALID_LOCALE/);
  for (const code of contentLanguages) assert.equal(contentLanguage(code), code);
  assert.throws(() => contentLanguage('he'), /UNSUPPORTED_CONTENT_LANGUAGE/);
  const selection = { ui: 'de', content: 'ar', edition: 'pt-BR', metadata: 'en' };
  assert.deepEqual(localeSelection(selection), selection);
  assert.equal(localeDirection('ar'), 'rtl');
  assert.equal(localeDirection('zh-Hans'), 'ltr');
  const fallback = message('app.loading', 'de');
  assert.equal(fallback.fallback, true);
  assert.equal(fallback.resolvedLocale, 'ru');
  assert.equal(fallback.missing, false);
  assert.equal(message('app.loading', 'ru').fallback, false);
  assert.equal(message('app.loading', 'de', {}).missing, true);
  assert.equal(message('app.loading', 'de', {}).resolvedLocale, 'und');
  assert.equal(message('app.loading', 'de', { de: { 'app.loading': 'Laden…' } }).text, 'Laden…');
  const pseudo = message('app.loading', 'ru', undefined, true);
  assert.equal(pseudo.text, pseudoLocalize(message('app.loading', 'ru').text));
  assert.ok(pseudo.text.length > message('app.loading', 'ru').text.length * 1.5);
});
