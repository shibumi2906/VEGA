import { IdentityError, type Actor } from '../../identity/service.js';
import { Projects } from '../../projects/service.js';
import type { PoolClient } from '@vega/persistence';
import { AiCredentialCipher } from './cipher.js';

export class AiCredentials {
  private readonly cipher: AiCredentialCipher | undefined;
  constructor(
    readonly projects: Projects,
    encryptionKey?: string,
  ) {
    this.cipher = encryptionKey ? new AiCredentialCipher(encryptionKey) : undefined;
  }
  private async statusIn(c: PoolClient, actor: Actor) {
    const row = (
      await c.query<{ configured: boolean; version: number; updated_at: Date }>(
        'SELECT encrypted_key IS NOT NULL AS configured,version,updated_at FROM ai_credentials WHERE organization_id=$1',
        [actor.organizationId],
      )
    ).rows[0];
    return {
      configured: row?.configured ?? false,
      version: row?.version ?? 0,
      updatedAt: row?.updated_at ?? null,
      storageAvailable: !!this.cipher,
      verification: 'not_checked' as const,
    };
  }
  status(actor: Actor) {
    return this.projects.run(actor, async (c) => {
      await this.projects.identity.requireAdministrator(actor, c);
      return this.statusIn(c, actor);
    });
  }
  save(actor: Actor, key: unknown, expectedVersion: number) {
    return this.change(actor, key, expectedVersion, false);
  }
  remove(actor: Actor, expectedVersion: number) {
    return this.change(actor, undefined, expectedVersion, true);
  }
  private change(actor: Actor, key: unknown, expectedVersion: number, remove: boolean) {
    return this.projects.run(actor, async (c) => {
      await this.projects.identity.requireAdministrator(actor, c);
      if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0)
        throw new IdentityError(422, 'AI_CREDENTIAL_VERSION_INVALID');
      let encrypted: string | null = null;
      if (!remove) {
        if (!this.cipher) throw new IdentityError(503, 'AI_CREDENTIAL_STORAGE_UNAVAILABLE');
        if (typeof key !== 'string' || !/^sk-[A-Za-z0-9_-]{20,1020}$/.test(key.trim()))
          throw new IdentityError(422, 'OPENAI_API_KEY_INVALID');
        encrypted = this.cipher.seal(key.trim(), actor.organizationId);
      }
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,96))', [
        actor.organizationId,
      ]);
      const current = await this.statusIn(c, actor);
      if (current.version !== expectedVersion)
        throw new IdentityError(409, 'AI_CREDENTIAL_VERSION_CONFLICT');
      await c.query(
        'INSERT INTO ai_credentials(organization_id,encrypted_key,version,updated_by) VALUES($1,$2,1,$3) ON CONFLICT(organization_id) DO UPDATE SET encrypted_key=$2,version=ai_credentials.version+1,updated_by=$3,updated_at=clock_timestamp()',
        [actor.organizationId, encrypted, actor.userId],
      );
      return this.statusIn(c, actor);
    });
  }
  /** Server-side use only. No HTTP route returns this value. */
  loadForGeneration(actor: Actor, projectId: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.loadActive(c, actor, projectId, 'ai.run');
      if (!this.cipher) throw new IdentityError(503, 'AI_CREDENTIAL_STORAGE_UNAVAILABLE');
      const row = (
        await c.query<{ encrypted_key: string | null }>(
          'SELECT encrypted_key FROM ai_credentials WHERE organization_id=$1',
          [actor.organizationId],
        )
      ).rows[0];
      if (!row?.encrypted_key) throw new IdentityError(409, 'OPENAI_API_KEY_REQUIRED');
      try {
        return this.cipher.open(row.encrypted_key, actor.organizationId);
      } catch {
        throw new IdentityError(503, 'AI_CREDENTIAL_DECRYPT_FAILED');
      }
    });
  }
}
