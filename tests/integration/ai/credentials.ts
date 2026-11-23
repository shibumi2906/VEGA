import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  AiCredentials,
  type Actor,
  type IdentityService,
} from '../../../packages/application/dist/index.js';
import type { Pool } from '../../../packages/persistence/src/index.js';
import { aiFixture } from './fixture.js';

export async function verifyAiCredentialStorage(
  pool: Pool,
  identity: IdentityService,
  actor: Actor,
) {
  const { works, project } = await aiFixture(pool, identity, actor);
  const encryption = randomBytes(32).toString('hex');
  const service = new AiCredentials(works.projects, encryption);
  const initial = await service.status(actor);
  const key = 'sk-proj-' + 'synthetic-postgres-only'.repeat(3);
  const saved = await service.save(actor, key, initial.version);
  assert.equal(saved.configured, true);
  const stored = await works.projects.run(actor, (c) =>
    c.query('SELECT encrypted_key FROM ai_credentials WHERE organization_id=$1', [
      actor.organizationId,
    ]),
  );
  assert.notEqual(stored.rows[0].encrypted_key, key);
  assert.ok(stored.rows[0].encrypted_key.startsWith('v1:'));
  assert.equal(await service.loadForGeneration(actor, project.id), key);
  const gemini = new AiCredentials(works.projects, encryption, 'gemini');
  const geminiKey = 'AQ.syntheticGeminiKeyForPostgresOnly';
  await assert.rejects(
    gemini.save(actor, geminiKey + ' extra text', 0, project.id),
    /GEMINI_API_KEY_INVALID/,
  );
  const geminiSaved = await gemini.save(actor, ` ${geminiKey} `, 0, project.id);
  assert.equal((await gemini.status(actor)).configured, true);
  assert.equal(geminiSaved.projectId, project.id);
  assert.equal(await gemini.loadForGeneration(actor, project.id), geminiKey);
  assert.equal(await service.loadForGeneration(actor, project.id), key);
  assert.equal(JSON.stringify(geminiSaved).includes(geminiKey), false);
  const otherProject = (await aiFixture(pool, identity, actor)).project;
  await assert.rejects(
    gemini.loadForGeneration(actor, otherProject.id),
    /GEMINI_PROJECT_NOT_APPROVED/,
  );
  await gemini.remove(actor, geminiSaved.version);
  await assert.rejects(gemini.loadForGeneration(actor, project.id), /GEMINI_PROJECT_NOT_APPROVED/);
  await assert.rejects(service.save(actor, key, initial.version), /VERSION_CONFLICT/);
  const otherTenant = await works.projects.run({ ...actor, organizationId: randomUUID() }, (c) =>
    c.query('SELECT encrypted_key FROM ai_credentials'),
  );
  assert.equal(otherTenant.rowCount, 0);
  const removed = await service.remove(actor, saved.version);
  assert.equal(removed.configured, false);
  await assert.rejects(service.loadForGeneration(actor, project.id), /API_KEY_REQUIRED/);
  const audit = await works.projects.run(actor, (c) =>
    c.query(
      "SELECT action FROM audit_events WHERE organization_id=$1 AND action IN ('ai.credential.saved','ai.credential.removed') ORDER BY created_at",
      [actor.organizationId],
    ),
  );
  assert.ok(audit.rows.some((row) => row.action === 'ai.credential.saved'));
  assert.ok(audit.rows.some((row) => row.action === 'ai.credential.removed'));
}
