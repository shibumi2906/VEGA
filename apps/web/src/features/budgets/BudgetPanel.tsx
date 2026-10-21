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
    <section aria-label="Бюджет AI">
      <h4>Бюджет AI</h4>
      {account ? (
        <p>
          Лимит {usdMicros(account.limit_micros)} · резерв {usdMicros(account.reserved_micros)} ·
          расход {usdMicros(account.spent_micros)}
        </p>
      ) : !quote ? (
        <p>Администратор должен задать лимит.</p>
      ) : null}
      {quote && (
        <p role="status">
          Максимум до запуска: {usdMicros(quote.maxMicros)} USD · {quote.chunks} шагов · до{' '}
          {quote.maxAttempts} попыток на шаг. Синтетическая стоимость Fake.
        </p>
      )}
    </section>
  );
}
