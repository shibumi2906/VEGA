import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
export const stageInputs = {
  145: [
    'cloudProvider',
    'region',
    'monthlyBudget',
    'testBudget',
    'currency',
    'datasetGiB',
    'objectGiB',
    'monthlyGrowthGiB',
    'monthlyEgressGiB',
    'retentionDays',
    'cancellationWindowHours',
    'backupRetentionDays',
    'legalHoldOwner',
    'localEncryptedCopyPolicy',
  ],
  146: ['retentionDays', 'cancellationWindowHours', 'backupRetentionDays', 'legalHoldOwner'],
  147: ['cloudProvider', 'region', 'monthlyBudget', 'testBudget', 'currency'],
  148: ['cloudProvider', 'region', 'testBudget'],
  149: ['backupRetentionDays', 'keyEscrowOwner', 'restoreOperators', 'localEncryptedCopyPolicy'],
  150: ['restoreOperators', 'keyEscrowOwner'],
  151: [
    'textProvider',
    'providerRegions',
    'providerDataRetentionPolicy',
    'approvedDataClasses',
    'providerTestSpendingCap',
  ],
  152: [
    'imageProvider',
    'providerRegions',
    'providerDataRetentionPolicy',
    'approvedDataClasses',
    'providerTestSpendingCap',
  ],
  153: [
    'mtProvider',
    'providerRegions',
    'providerDataRetentionPolicy',
    'approvedDataClasses',
    'providerTestSpendingCap',
  ],
  154: [
    'videoProvider',
    'videoModel',
    'videoRegion',
    'mediaBriefDecision',
    'videoDurationLimitSeconds',
    'videoAttemptLimit',
    'videoTestSpendingCap',
    'providerDataRetentionPolicy',
    'approvedDataClasses',
  ],
  155: ['mediaBriefDecision', 'videoTestSpendingCap'],
  156: ['mediaBriefDecision', 'videoTestSpendingCap'],
};
export function productionReadiness(manifest) {
  const decisions = manifest?.decisions;
  const required = [...new Set(Object.values(stageInputs).flat())];
  const absent = (key) =>
    decisions?.[key] === null ||
    decisions?.[key] === undefined ||
    decisions?.[key] === '' ||
    (Array.isArray(decisions?.[key]) && !decisions[key].length);
  const missing = required.filter(absent);
  const targets = {
    activeUsers: 500,
    ordinaryRequestsPerSecond: 100,
    concurrentTextJobs: 50,
    concurrentHeavyJobs: 10,
    rpoMinutes: 15,
    rtoHours: 4,
  };
  const invalid = Object.entries(targets)
    .filter(([key, value]) => manifest?.targets?.[key] !== value)
    .map(([key]) => 'targets.' + key);
  for (const key of [
    'monthlyBudget',
    'testBudget',
    'datasetGiB',
    'objectGiB',
    'monthlyGrowthGiB',
    'monthlyEgressGiB',
    'retentionDays',
    'cancellationWindowHours',
    'backupRetentionDays',
    'providerTestSpendingCap',
    'videoDurationLimitSeconds',
    'videoAttemptLimit',
    'videoTestSpendingCap',
  ]) {
    if (
      !absent(key) &&
      (typeof decisions[key] !== 'number' ||
        !Number.isFinite(decisions[key]) ||
        decisions[key] <= 0)
    )
      invalid.push('decisions.' + key);
  }
  return {
    ready: false,
    status: 'NOT_READY',
    missing,
    invalid,
    stages: Object.entries(stageInputs).map(([id, fields]) => ({
      id: Number(id),
      status: 'blocked',
      missing: fields.filter(absent),
      dependency: Number(id) - 1,
      remaining:
        'Нужны реализация и фактические доказательства карточки; заполненные поля не являются проверкой.',
    })),
    reason:
      'Этапы145–156 требуют реализации и фактических проверок; заполнение решений само по себе не включает операции.',
  };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const manifest = JSON.parse(
    await readFile(
      new URL('../../infra/environments/pending-decisions.json', import.meta.url),
      'utf8',
    ),
  );
  console.log(JSON.stringify(productionReadiness(manifest), null, 2));
  process.exitCode = 2;
}
