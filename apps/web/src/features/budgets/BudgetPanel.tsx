import { ui } from '@vega/i18n';
export function usdMicros(value: string) {
  return '$' + value.padStart(7, '0').slice(0, -6) + '.' + value.padStart(7, '0').slice(-6);
}
export interface AiQuote {
  id: string;
  maxMicros: string;
  currency: string;
  maxUnits: number;
  chunks: number;
  maxAttempts: number;
}
export function BudgetPanel({
  account,
  quote,
}: {
  account: { limit_micros: string; reserved_micros: string; spent_micros: string } | null;
  quote: AiQuote | null;
}) {
  return (
    <section aria-label={ui('ui.9c022c601e4d')}>
      <h4>{ui('ui.9c022c601e4d')}</h4>
      {account ? (
        <p>
          {ui('ui.c7398fe9c11d')}
          {usdMicros(account.limit_micros)}
          {ui('ui.a44ebf15e2b7')}
          {usdMicros(account.reserved_micros)}
          {ui('ui.d18496f65d92')}
          {usdMicros(account.spent_micros)}
        </p>
      ) : !quote ? (
        <p>{ui('ui.562a689b0fde')}</p>
      ) : null}
      {quote && (
        <p role="status">
          {ui('ui.93af5b5ce752')}
          {usdMicros(quote.maxMicros)}
          {ui('ui.c024828e2a98')}
          {quote.chunks}
          {ui('ui.575d385a4b6d')} {quote.maxAttempts}
          {ui('ui.4899831d5a0f')}
        </p>
      )}
    </section>
  );
}
