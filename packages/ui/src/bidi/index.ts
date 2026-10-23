/** Direction applies to content spans, independently of the Russian operator UI. */
export const contentDirection = (locale: string): 'rtl' | 'ltr' =>
  locale.split('-')[0] === 'ar' ? 'rtl' : 'ltr';
export const bidiIsolationStyle = { unicodeBidi: 'isolate' } as const;
