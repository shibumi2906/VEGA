import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PendingDeletion } from '../../../packages/application/src/operations/deletion/service.js';
import { PendingRealProviders } from '../../../apps/worker/src/adapters/pending-providers.js';
import { productionReadiness } from '../../../tools/operator/check-production-readiness.mjs';
test('145-156: placeholders cannot enable purge, restore or external providers', () => {
  const deletion = new PendingDeletion(),
    providers = new PendingRealProviders();
  assert.throws(() => deletion.request(), /DELETION_NOT_CONFIGURED/);
  assert.throws(() => deletion.purge(), /DELETION_NOT_CONFIGURED/);
  assert.throws(() => deletion.replayTombstones(), /NOT_IMPLEMENTED/);
  assert.throws(() => providers.text(), /TEXT_PROVIDER_NOT_CONFIGURED/);
  assert.throws(() => providers.image(), /IMAGE_PROVIDER_NOT_CONFIGURED/);
  assert.throws(() => providers.translate(), /MT_PROVIDER_NOT_CONFIGURED/);
  assert.throws(() => providers.video(), /VIDEO_PROVIDER_NOT_CONFIGURED/);
});
test('145-156: incomplete decisions and filled template both remain NOT_READY', async () => {
  const manifest = JSON.parse(await readFile('infra/environments/pending-decisions.json', 'utf8'));
  const result = productionReadiness(manifest);
  assert.equal(result.ready, false);
  assert.ok(result.missing.includes('cloudProvider'));
  assert.deepEqual(manifest.targets, {
    activeUsers: 500,
    ordinaryRequestsPerSecond: 100,
    concurrentTextJobs: 50,
    concurrentHeavyJobs: 10,
    rpoMinutes: 15,
    rtoHours: 4,
  });
  assert.equal(manifest.enabled, false);
  assert.equal(manifest.operations.purge, false);
  assert.equal(
    productionReadiness({
      ...manifest,
      decisions: Object.fromEntries(Object.keys(manifest.decisions).map((key) => [key, 'filled'])),
    }).ready,
    false,
  );
});
