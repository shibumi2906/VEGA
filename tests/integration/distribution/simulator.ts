import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  Distribution,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { verifyReleases } from '../releases/lifecycle.js';
export async function verifyDistribution(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await verifyReleases(pool, identity, actor, storage),
    s = new Distribution(f.service),
    metadata = {
      version: 1,
      title: 'Teste de publicação',
      locale: 'pt-BR',
      description: 'Контент синтетического выпуска',
    };
  assert.equal(s.channel.capabilities().simulator, true);
  const operation = randomUUID(),
    prepared = await s.prepare(
      actor,
      f.projectId,
      f.releaseId,
      operation,
      metadata,
      'timeout-after-commit',
    );
  assert.equal(
    (await s.prepare(actor, f.projectId, f.releaseId, operation, metadata, 'timeout-after-commit'))
      .jobId,
    prepared.jobId,
  );
  await assert.rejects(
    s.prepare(
      actor,
      f.projectId,
      f.releaseId,
      operation,
      { ...metadata, version: 2 },
      'timeout-after-commit',
    ),
    /OPERATION_CONFLICT/,
  );
  await assert.rejects(
    s.prepare(actor, f.projectId, f.releaseId, randomUUID(), metadata, 'unsupported'),
    /UNSUPPORTED/,
  );
  const job = await s.releases.jobs.claim(actor, randomUUID(), 60000);
  assert.equal(job?.id, prepared.jobId);
  assert.ok(job);
  const sent = await s.execute(actor, {
    id: job.id,
    workerId: job.lease_owner!,
    token: job.fencing_token,
  });
  assert.equal(sent.state, 'unknown');
  assert.equal((await s.get(actor, f.projectId, operation)).attempts, 1);
  assert.equal((await s.reconcile(actor, f.projectId, operation)).state, 'published');
  assert.equal((await s.get(actor, f.projectId, operation)).attempts, 1);
  const effect = await s.projects.run(actor, (c) =>
    c.query(
      'SELECT count(*) FROM channel_simulator_effects WHERE organization_id=$1 AND operation_id=$2',
      [actor.organizationId, operation],
    ),
  );
  assert.equal(effect.rows[0].count, '1');
  const existing = await s.channel.status(actor, f.projectId, operation);
  // A duplicate transport call uses the same external operation key and has one effect.
  const row = await s.get(actor, f.projectId, operation);
  await assert.rejects(
    s.channel.publish(actor, {
      projectId: f.projectId,
      operationId: operation,
      requestHash: row.request_hash,
      artifactHash: 'unused',
      metadata,
      scenario: 'timeout-after-commit',
    }),
    /OUTCOME_UNKNOWN/,
  );
  assert.equal(
    (await s.channel.status(actor, f.projectId, operation)).externalId,
    existing.externalId,
  );
  assert.equal((await s.recall(actor, f.projectId, operation)).state, 'recalled');
  assert.equal(
    (await s.get(actor, f.projectId, operation)).history.filter((r) => r.action === 'recall')
      .length,
    1,
  );
  assert.equal(
    (await s.releases.list(actor, f.projectId)).items.find((r) => r.id === f.releaseId)
      ?.revoke_reason,
    null,
  );
  assert.equal((await s.channel.statistics(actor, f.projectId, operation)).simulator, true);
  await s.releases.revoke(actor, f.projectId, f.releaseId, 'Проверка отдельного от recall отзыва');
  await assert.rejects(
    s.prepare(actor, f.projectId, f.releaseId, randomUUID(), metadata),
    /RELEASE_REVOKED/,
  );
}
