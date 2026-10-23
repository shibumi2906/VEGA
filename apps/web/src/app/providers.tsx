import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { localeSelection, message, type LocaleSelection, type MessageKey } from '@vega/i18n';

const technicalLocales: LocaleSelection = {
  ui: 'ru',
  content: 'ru',
  edition: 'ru',
  metadata: 'ru',
};
const LocaleContext = createContext({ locales: technicalLocales, pseudo: false });
export function Providers({
  children,
  locales = technicalLocales,
  pseudo = false,
}: {
  children: ReactNode;
  locales?: LocaleSelection;
  pseudo?: boolean;
}) {
  const value = useMemo(() => ({ locales: localeSelection(locales), pseudo }), [locales, pseudo]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}
export function LocalizedText({ id }: { id: MessageKey }) {
  const { locales, pseudo } = useContext(LocaleContext);
  const result = message(id, locales.ui, undefined, pseudo);
  return (
    <span
      lang={result.resolvedLocale}
      data-locale-fallback={result.fallback || undefined}
      data-locale-missing={result.missing || undefined}
      data-i18n-key={id}
    >
      {result.text}
    </span>
  );
}
