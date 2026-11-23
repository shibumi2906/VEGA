import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  Releases,
  ProductionProfiles,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import { profileTemplate } from '../../../packages/domain/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { layoutFixture } from '../layout/model.js';
export async function verifyReleases(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await layoutFixture(pool, identity, actor, storage),
    s = new Releases(f.service),
    profile = profileTemplate();
  profile.size.bleedMm = f.d.size.bleed;
  const p = await new ProductionProfiles(f.service.rights).save(actor, f.project.id, {
    document: profile,
    expectedVersion: 0,
  });
  await s.projects.access.create(actor, {
    principalKind: 'user',
    principalId: actor.userId,
    action: 'works.export',
    effect: 'allow',
    scope: { projectId: f.project.id },
    expiresAt: null,
  });
  const lease = await f.service.lock(actor, f.project.id, f.row.id, 'acquire'),
    locked = await f.service.spreadLock(
      actor,
      f.project.id,
      f.row.id,
      f.d.spreads[0]!.id,
      true,
      lease.token,
    );
  await f.service.approveSpread(actor, f.project.id, locked.id, f.d.spreads[0]!.id, locked.hash);
  const bad = structuredClone(profile);
  bad.size.widthMm = 200;
  bad.size.bleedMm = 0;
  const bp = await s.profiles.save(actor, f.project.id, { document: bad, expectedVersion: 0 }),
    bc = await s.check(actor, f.project.id, locked.id, bp.id, '*');
  assert.ok(bc.issues.some((i) => i.code === 'SIZE_MISMATCH'));
  assert.ok(bc.issues.some((i) => i.code === 'BLEED_MISMATCH'));
  await assert.rejects(s.build(actor, f.project.id, bc.id), /PREFLIGHT_BLOCKED/);
  const check = await s.check(actor, f.project.id, locked.id, p.id, '*');
  assert.equal(check.ready, true, JSON.stringify(check));
  const build = await s.build(actor, f.project.id, check.id);
  await assert.rejects(s.candidate(actor, f.project.id, build.id), /NOT_FOUND/);
  const job = await s.jobs.claim(actor, randomUUID(), 60000);
  assert.equal(job?.id, build.id);
  assert.ok(job);
  const proof = await s.execute(actor, {
    id: job.id,
    workerId: job.lease_owner!,
    token: job.fencing_token,
  });
  assert.ok(proof.artifactHash);
  const candidate = await s.candidate(actor, f.project.id, build.id);
  assert.equal(candidate.artifactHash, proof.artifactHash);
  assert.equal(candidate.previewSourceHash, proof.artifactHash);
  await assert.rejects(
    s.approve(actor, f.project.id, build.id, '*', randomUUID(), '0'.repeat(64)),
    /PREVIEW_HASH_MISMATCH/,
  );
  const operation = randomUUID(),
    first = await s.approve(actor, f.project.id, build.id, '*', operation, proof.artifactHash),
    retry = await s.approve(actor, f.project.id, build.id, '*', operation, proof.artifactHash);
  assert.equal(first.id, retry.id);
  const second = await s.approve(
    actor,
    f.project.id,
    build.id,
    'BR',
    randomUUID(),
    proof.artifactHash,
  );
  assert.notEqual(first.id, second.id);
  const packRequest = randomUUID();
  const members = [first.id, second.id];
  const [pack, packRetry] = await Promise.all([
    s.buildPack(actor, f.project.id, members, packRequest),
    s.buildPack(actor, f.project.id, members, packRequest),
  ]);
  assert.equal(pack.id, packRetry.id);
  await assert.rejects(
    s.buildPack(actor, f.project.id, [second.id], packRequest),
    /OPERATION_CONFLICT/,
  );
  await assert.rejects(s.packStatus(actor, f.project.id, pack.id, true), /NOT_READY/);
  const expired = (await s.jobs.claim(actor, randomUUID(), 10))!;
  assert.equal(expired.id, pack.id);
  await new Promise((resolve) => setTimeout(resolve, 30));
  const reclaimed = (await s.jobs.claim(actor, randomUUID(), 60000))!;
  assert.equal(reclaimed.id, pack.id);
  await assert.rejects(
    s.execute(actor, {
      id: expired.id,
      workerId: expired.lease_owner!,
      token: expired.fencing_token,
    }),
    /STALE_JOB_LEASE/,
  );
  await s.execute(actor, {
    id: reclaimed.id,
    workerId: reclaimed.lease_owner!,
    token: reclaimed.fencing_token,
  });
  const packed = await s.packStatus(actor, f.project.id, pack.id, true);
  assert.ok('bytes' in packed);
  const zip = Buffer.from(packed.bytes!, 'base64');
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  assert.equal(zip.readUInt16LE(zip.length - 12), 3);
  assert.ok(zip.includes(Buffer.from(proof.artifactHash)));
  assert.equal((await s.packStatus(actor, f.project.id, pack.id)).state, 'completed');
  await assert.rejects(
    s.approve(actor, f.project.id, build.id, 'BR', operation, proof.artifactHash),
    /OPERATION_CONFLICT/,
  );
  const blocked = await s.buildPack(actor, f.project.id, members, randomUUID());
  await s.revoke(actor, f.project.id, first.id, 'Проверка отзыва');
  const blockedJob = (await s.jobs.claim(actor, randomUUID(), 60000))!;
  assert.equal(blockedJob.id, blocked.id);
  await s.execute(actor, {
    id: blockedJob.id,
    workerId: blockedJob.lease_owner!,
    token: blockedJob.fencing_token,
  });
  const blockedStatus = await s.packStatus(actor, f.project.id, blocked.id);
  assert.equal(blockedStatus.state, 'failed');
  assert.ok('report' in blockedStatus);
  assert.deepEqual(blockedStatus.report, { code: 'RELEASE_PACK_INPUT_UNAVAILABLE' });
  await assert.rejects(s.packStatus(actor, f.project.id, blocked.id, true), /NOT_READY/);
  await assert.rejects(s.packStatus(actor, f.project.id, pack.id, true), /INPUT_UNAVAILABLE/);
  const list = await s.list(actor, f.project.id);
  assert.equal(list.items.length, 2);
  assert.ok(list.items.find((r) => r.id === first.id)?.revoke_reason);
  assert.equal((await s.candidate(actor, f.project.id, build.id)).artifactHash, proof.artifactHash);
  const deny = await s.projects.access.create(actor, {
    principalKind: 'user',
    principalId: actor.userId,
    action: 'works.export',
    effect: 'deny',
    scope: { projectId: f.project.id, workId: f.scope.workId },
    expiresAt: null,
  });
  await assert.rejects(s.candidate(actor, f.project.id, build.id), /ACCESS_DENIED/);
  await assert.rejects(s.jobs.get(actor, build.id), /ACCESS_DENIED/);
  await assert.rejects(s.packStatus(actor, f.project.id, pack.id, true), /ACCESS_DENIED/);
  await assert.rejects(
    s.approve(actor, f.project.id, build.id, '*', randomUUID(), proof.artifactHash),
    /ACCESS_DENIED/,
  );
  await s.projects.access.revoke(actor, deny.id);
  await s.projects.run(actor, async (c) => {
    await assert.rejects(
      c.query('UPDATE release_artifacts SET artifact_hash=$2 WHERE job_id=$1', [
        build.id,
        '0'.repeat(64),
      ]),
      /permission denied|Immutable/i,
    );
  });
  return { service: s, projectId: f.project.id, releaseId: second.id, candidateId: build.id };
}
