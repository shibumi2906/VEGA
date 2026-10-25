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
  const service = new AiCredentials(works.projects, randomBytes(32).toString('hex'));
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
