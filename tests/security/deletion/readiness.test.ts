import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
  calculateCapacity,
  capacityCategories,
} from '../../../tools/operator/calculate-capacity.mjs';
import { productionReadiness } from '../../../tools/operator/check-production-readiness.mjs';
test('145: quotes preserve currencies, exact money, separate trial budget and missing inputs', () => {
  const incomplete = calculateCapacity({ currency: null, quotes: {} });
  assert.equal(incomplete.totals, null);
  assert.ok(incomplete.missing.includes('quotes.backup'));
  const quotes = Object.fromEntries(
    capacityCategories.map((category) => [
      category,
      {
        source: 'https://example.invalid/synthetic-test-prices',
        asOf: '2026-10-23',
        currency: 'USD',
        unit: 'test-unit',
        unitPriceMicros: 125000,
        monthlyUnits: 10,
        testUnits: 2,
      },
    ]),
  );
  const input = {
    currency: 'USD',
    quotes,
    monthlyBudgetMicros: 10000000,
    testBudgetMicros: 1999999,
  };
  const report = calculateCapacity(input);
  assert.deepEqual(report.totals, { monthlyMicros: '10000000', testMicros: '2000000' });
  assert.equal(report.withinMonthlyBudget, true);
  assert.equal(report.withinTestBudget, false);
  assert.equal(report.provisionAllowed, false);
  assert.throws(
    () =>
      calculateCapacity({
        ...input,
        quotes: { ...quotes, egress: { ...quotes.egress, currency: 'EUR' } },
      }),
    /QUOTE_INVALID/,
  );
  assert.throws(
    () =>
      calculateCapacity({
        ...input,
        quotes: { ...quotes, api: { ...quotes.api, unitPriceMicros: -1 } },
      }),
    /QUANTITY_INVALID/,
  );
  assert.throws(
    () =>
      calculateCapacity({
        ...input,
        quotes: { ...quotes, api: { ...quotes.api, monthlyUnits: NaN } },
      }),
    /QUANTITY_INVALID/,
  );
  const huge = calculateCapacity({
    ...input,
    quotes: Object.fromEntries(
      capacityCategories.map((category) => [
        category,
        { ...quotes[category], unitPriceMicros: 9007199254740991, monthlyUnits: 2 },
      ]),
    ),
  });
  assert.equal(huge.totals?.monthlyMicros, '144115188075855856');
});
test('145-156: deleted fields do not bypass missing decisions; targets cannot silently change', async () => {
  const manifest = JSON.parse(await readFile('infra/environments/pending-decisions.json', 'utf8'));
  const report = productionReadiness({ ...manifest, decisions: {} });
  assert.ok(report.missing.includes('videoProvider'));
  assert.ok(report.missing.includes('region'));
  assert.equal(report.stages.length, 12);
  assert.ok(
    productionReadiness({
      ...manifest,
      targets: { ...manifest.targets, activeUsers: 1 },
    }).invalid.includes('targets.activeUsers'),
  );
  assert.ok(
    productionReadiness({
      ...manifest,
      decisions: { ...manifest.decisions, testBudget: -2 },
    }).invalid.includes('decisions.testBudget'),
  );
});
