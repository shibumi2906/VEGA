import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
export const capacityCategories = [
  'api',
  'database',
  'objects',
  'backup',
  'textAi',
  'heavyAi',
  'egress',
  'keysLogs',
];
/** Quotes are input data, never baked-in vendor prices. All totals use integer currency micros. */
export function calculateCapacity(input) {
  const missing = [];
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('CAPACITY_INPUT_INVALID');
  const currency = input.currency;
  if (currency === null || currency === undefined) missing.push('currency');
  else if (!/^[A-Z]{3}$/.test(currency)) throw new Error('CAPACITY_CURRENCY_INVALID');
  const rows = [];
  for (const category of capacityCategories) {
    const quote = input.quotes?.[category];
    if (!quote) {
      missing.push('quotes.' + category);
      continue;
    }
    const fields = [
      'source',
      'asOf',
      'currency',
      'unit',
      'unitPriceMicros',
      'monthlyUnits',
      'testUnits',
    ];
    for (const field of fields)
      if (quote[field] === null || quote[field] === undefined || quote[field] === '')
        missing.push('quotes.' + category + '.' + field);
    if (
      fields.some(
        (field) => quote[field] === null || quote[field] === undefined || quote[field] === '',
      )
    )
      continue;
    if (
      quote.currency !== currency ||
      !/^https:\/\//.test(quote.source) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(quote.asOf) ||
      !Number.isFinite(Date.parse(quote.asOf)) ||
      typeof quote.unit !== 'string'
    )
      throw new Error('CAPACITY_QUOTE_INVALID');
    for (const field of ['unitPriceMicros', 'monthlyUnits', 'testUnits'])
      if (!Number.isSafeInteger(quote[field]) || quote[field] < 0)
        throw new Error('CAPACITY_QUANTITY_INVALID');
    const monthly = BigInt(quote.unitPriceMicros) * BigInt(quote.monthlyUnits),
      test = BigInt(quote.unitPriceMicros) * BigInt(quote.testUnits);
    rows.push({
      category,
      unit: quote.unit,
      source: quote.source,
      asOf: quote.asOf,
      monthlyMicros: monthly.toString(),
      testMicros: test.toString(),
    });
  }
  for (const field of ['monthlyBudgetMicros', 'testBudgetMicros']) {
    if (input[field] === null || input[field] === undefined) missing.push(field);
    else if (!Number.isSafeInteger(input[field]) || input[field] < 0)
      throw new Error('CAPACITY_BUDGET_INVALID');
  }
  if (missing.length)
    return {
      status: 'INPUT_REQUIRED',
      currency: currency ?? null,
      missing,
      totals: null,
      rows,
      provisionAllowed: false,
    };
  const monthly = rows.reduce((sum, row) => sum + BigInt(row.monthlyMicros), 0n),
    test = rows.reduce((sum, row) => sum + BigInt(row.testMicros), 0n);
  return {
    status: 'CALCULATED',
    currency,
    missing: [],
    rows,
    totals: { monthlyMicros: monthly.toString(), testMicros: test.toString() },
    withinMonthlyBudget: monthly <= BigInt(input.monthlyBudgetMicros),
    withinTestBudget: test <= BigInt(input.testBudgetMicros),
    provisionAllowed: false,
    note: 'Расчёт не разрешает provisioning. Проверьте актуальность тарифов, налоги и отдельные сценарии low/base/peak.',
  };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const input = JSON.parse(
    await readFile(
      process.argv[2] ?? new URL('../../infra/environments/capacity-input.json', import.meta.url),
      'utf8',
    ),
  );
  const report = calculateCapacity(input);
  console.log(JSON.stringify(report, null, 2));
  if (report.status !== 'CALCULATED' || !report.withinMonthlyBudget || !report.withinTestBudget)
    process.exitCode = 2;
}
