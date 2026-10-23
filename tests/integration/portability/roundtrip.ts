import { configuration } from '../../../tools/database/config.js';
import { migrate } from '../../../tools/database/migrate.js';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID, createPublicKey } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  IdentityService,
  Layouts,
  Rights,
  Assets,
  Projects,
  Portability,
  AgeEncryption,
  ProductionProfiles,
  Canon,
  AssetScanner,
  DockerScanner,
  digest,
  type Actor,
} from '../../../packages/application/dist/index.js';
import { profileTemplate } from '../../../packages/domain/dist/index.js';
import { Pool } from '../../../packages/persistence/src/index.js';
import type { S3Storage } from '../../../packages/platform/src/index.js';
import { layoutFixture } from '../layout/model.js';
export async function verifyPortability(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
  storage: S3Storage,
) {
  const f = await layoutFixture(pool, identity, actor, storage),
    keys = generateKeyPairSync('ed25519'),
    s = new Portability(f.service, keys.privateKey);
  await s.projects.access.create(actor, {
    principalKind: 'user',
    principalId: actor.userId,
    action: 'works.export',
    effect: 'allow',
    scope: { projectId: f.project.id },
    expiresAt: null,
  });
  await new ProductionProfiles(f.service.rights).save(actor, f.project.id, {
    document: profileTemplate(),
    expectedVersion: 0,
  });
  const uploads = f.service.rights.uploads,
    assetRecords: { versionId: string; hash: string; data: Buffer }[] = [];
  for (const name of ['reference', 'variant']) {
    const data = await readFile('tests/fixtures/studios/visual/' + name + '.png'),
      hash = digest(data),
      upload = await uploads.create(actor, f.project.id, {
        filename: name + '.png',
        mime: 'image/png',
        hash,
        size: data.length,
      });
    async function* body() {
      yield data;
    }
    await uploads.upload(actor, upload.id, body());
    await uploads.finalize(actor, upload.id, hash);
    assert.equal(
      (await new AssetScanner(uploads, new DockerScanner()).scan(actor, upload.id)).state,
      'clean',
    );
    const asset = await f.service.rights.addAsset(actor, upload.id, name, {
      source: 'synthetic portability fixture',
    });
    assetRecords.push({ ...asset, hash, data });
    if (name === 'reference')
      await f.service.rights.license(actor, asset.versionId, {
        holder: { kind: 'person', name: 'Synthetic owner' },
        territories: ['*'],
        channels: ['*'],
        ai: false,
        validFrom: '2020-01-01T00:00:00Z',
        validUntil: '2099-01-01T00:00:00Z',
        basis: 'owned',
      });
  }
  const concurrentPool = new Pool(configuration('vega_test', 'app'));
  try {
    const concurrentCanon = new Canon(new Projects(concurrentPool, identity));
    await s.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        const before = (
          await c.query(
            'SELECT count(*) FROM canon_branches WHERE organization_id=$1 AND project_id=$2',
            [actor.organizationId, f.project.id],
          )
        ).rows[0].count;
        await concurrentCanon.branch(actor, f.project.id, 'Concurrent export fixture');
        assert.equal(
          (
            await c.query(
              'SELECT count(*) FROM canon_branches WHERE organization_id=$1 AND project_id=$2',
              [actor.organizationId, f.project.id],
            )
          ).rows[0].count,
          before,
          'repeatable read freezes source tables together',
        );
      },
      'repeatable read',
    );
  } finally {
    await concurrentPool.end();
  }
  const pack = await s.pack(actor, f.project.id),
    before = await s.projects.run(actor, (c) => c.query('SELECT count(*) FROM projects'));
  assert.ok(pack.manifest.sections.works.count > 0);
  assert.ok(pack.manifest.sections.revisions.count > 0);
  const dry = await s.dryRun(pack.bytes, keys.publicKey);
  assert.equal(dry.primaryDataChanged, false);
  assert.equal(dry.aiCalls, 0);
  assert.equal(
    (await s.projects.run(actor, (c) => c.query('SELECT count(*) FROM projects'))).rows[0].count,
    before.rows[0].count,
  );
  const inspected = await s.archive.inspect(pack.bytes, keys.publicKey);
  assert.ok(
    inspected.files['assets/' + assetRecords[0]!.hash + '.bin']?.equals(assetRecords[0]!.data),
  );
  assert.equal(inspected.files['assets/' + assetRecords[1]!.hash + '.bin'], undefined);
  assert.ok(
    pack.manifest.exclusions.some((e) => e.scope === 'asset.' + assetRecords[1]!.versionId),
  );
  const credential = (
    await identity.pool.query('SELECT identity_private.credential_for($1) AS hash', [actor.userId])
  ).rows[0]?.hash;
  assert.ok(credential);
  for (const file of Object.values(inspected.files))
    assert.equal(file.includes(Buffer.from(credential)), false);
  assert.ok(!JSON.stringify(inspected.manifest).includes('provider_api_key'));
  await assert.rejects(
    s.archive.inspect(pack.bytes, generateKeyPairSync('ed25519').publicKey),
    /SIGNATURE_INVALID/,
  );
  await mkdir('artifacts/stage139', { recursive: true });
  const dir = resolve('artifacts/stage139'),
    identityPath = resolve(dir, 'identity.txt'),
    wrongPath = resolve(dir, 'wrong-identity.txt'),
    keygen = resolve('.tools/age/age/age-keygen.exe');
  // Synthetic private identities are ignored artifacts; do not print them.
  await writeFile(
    identityPath,
    execFileSync(keygen, [], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }),
  );
  await writeFile(
    wrongPath,
    execFileSync(keygen, [], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }),
  );
  const recipient = execFileSync(keygen, ['-y', identityPath], { windowsHide: true })
      .toString()
      .trim(),
    age = new AgeEncryption(),
    encrypted = await age.encrypt(pack.bytes, recipient),
    plain = await age.decrypt(encrypted, identityPath);
  assert.ok(plain.equals(pack.bytes));
  await assert.rejects(age.decrypt(encrypted, wrongPath), /AGE_FAILED/);
  const damaged = Buffer.from(encrypted);
  damaged[damaged.length - 1]! ^= 1;
  await assert.rejects(age.decrypt(damaged, identityPath), /AGE_FAILED/);
  const op = randomUUID(),
    imported = await s.import(actor, plain, createPublicKey(keys.privateKey), op);
  assert.notEqual(imported.projectId, f.project.id);
  assert.equal((await s.import(actor, plain, keys.publicKey, op)).projectId, imported.projectId);
  const restored = await f.service.get(actor, imported.projectId, String(imported.idMap[f.row.id]));
  assert.equal(
    Object.values(restored.content)[0]?.text,
    Object.values((await f.service.get(actor, f.project.id, f.row.id)).content)[0]?.text,
  );
  await assert.rejects(s.pack(actor, imported.projectId), /ACCESS_DENIED/);
  await s.projects.access.create(actor, {
    principalKind: 'user',
    principalId: actor.userId,
    action: 'works.export',
    effect: 'allow',
    scope: { projectId: imported.projectId },
    expiresAt: null,
  });
  const copy = await s.pack(actor, imported.projectId);
  assert.equal(copy.manifest.sections.revisions.count, pack.manifest.sections.revisions.count);
  const denied = await s.projects.access.create(actor, {
    principalKind: 'user',
    principalId: actor.userId,
    action: 'projects.read',
    effect: 'deny',
    scope: { projectId: imported.projectId },
    expiresAt: null,
  });
  await assert.rejects(s.import(actor, plain, keys.publicKey, op), /ACCESS_DENIED/);
  await s.projects.access.revoke(actor, denied.id);

  // Separate disposable database, fresh organization, no AI/provider rows or credentials are copied.
  const targetOwner = new Pool(configuration('vega_portability_test', 'migrator')),
    targetPool = new Pool(configuration('vega_portability_test', 'app')),
    targetIdentityPool = new Pool(configuration('vega_portability_test', 'identity'));
  try {
    await migrate(targetOwner);
    const organizationId = randomUUID(),
      userId = randomUUID(),
      sessionId = randomUUID();
    await targetOwner.query('INSERT INTO organizations(id,name) VALUES($1,$2)', [
      organizationId,
      'Portable offline fixture',
    ]);
    await targetOwner.query(
      "INSERT INTO users(id,organization_id,email,state,email_verified_at) VALUES($1,$2,$3,'active',now())",
      [userId, organizationId, userId + '@vega.test'],
    );
    await targetOwner.query(
      "INSERT INTO memberships(id,organization_id,user_id,role,state) VALUES($1,$2,$3,'admin','active')",
      [randomUUID(), organizationId, userId],
    );
    await targetOwner.query(
      "INSERT INTO auth_sessions(id,organization_id,user_id,token_digest,security_version,device_label,created_at,last_seen_at,absolute_expires_at,mfa_verified_at) VALUES($1,$2,$3,$4,1,'synthetic offline test',now(),now(),now()+interval '1 hour',now())",
      [sessionId, organizationId, userId, 'a'.repeat(32) + randomUUID().replaceAll('-', '')],
    );
    const targetActor: Actor = {
        organizationId,
        userId,
        sessionId,
        securityVersion: 1,
        role: 'admin',
      },
      targetIdentity = new IdentityService(
        targetIdentityPool,
        identity.hasher,
        identity.mail,
        identity.config,
      ),
      projects = new Projects(targetPool, targetIdentity),
      targetLayouts = new Layouts(new Rights(new Assets(projects, storage))),
      target = new Portability(targetLayouts, generateKeyPairSync('ed25519').privateKey);
    assert.equal((await projects.list(targetActor)).items.length, 0);
    const result = await target.import(targetActor, plain, keys.publicKey, randomUUID()),
      read = await targetLayouts.get(targetActor, result.projectId, String(result.idMap[f.row.id]));
    assert.equal(Object.values(read.content)[0]?.text, Object.values(restored.content)[0]?.text);
    assert.equal(
      (await target.import(targetActor, plain, keys.publicKey, randomUUID())).grantsFromArchive,
      0,
    );
    const brokenManifest = structuredClone(pack.manifest),
      brokenFiles = { ...inspected.files },
      path = 'data/work_branches.json',
      badRows = JSON.parse(brokenFiles[path]!.toString());
    badRows[0].work_id = randomUUID();
    brokenFiles[path] = Buffer.from(JSON.stringify(badRows));
    const file = brokenManifest.files.find((f) => f.path === path)!;
    file.size = brokenFiles[path]!.length;
    file.sha256 = (await import('../../../packages/application/dist/index.js')).digest(
      brokenFiles[path]!,
    );
    delete brokenFiles['manifest.json'];
    delete brokenFiles['signature.json'];
    const broken = await target.archive.build(brokenManifest, brokenFiles, keys.privateKey),
      count = (await projects.list(targetActor)).items.length;
    await assert.rejects(
      target.import(targetActor, broken, keys.publicKey, randomUUID()),
      /UNRESOLVED_REFERENCES|Snapshot|manifest/i,
    );
    assert.equal(
      (await projects.list(targetActor)).items.length,
      count,
      'rollback exposes no partial project',
    );
  } finally {
    await targetOwner.end();
    await targetPool.end();
    await targetIdentityPool.end();
  }

  await writeFile(dir + '/roundtrip.age', encrypted);
  await writeFile(dir + '/manifest.json', JSON.stringify(pack.manifest, null, 2));
  assert.ok(
    (await readFile(dir + '/roundtrip.age'))
      .subarray(0, 20)
      .toString()
      .includes('age-encryption.org'),
  );
}
