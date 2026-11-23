import { IdentityError, type Actor } from '../../identity/service.js';
import { Projects } from '../../projects/service.js';
import type { PoolClient } from '@vega/persistence';
import { AiCredentialCipher } from './cipher.js';

export class AiCredentials {
  private readonly cipher: AiCredentialCipher | undefined;
  constructor(
    readonly projects: Projects,
    encryptionKey?: string,
    readonly provider: 'openai' | 'gemini' = 'openai',
  ) {
    this.cipher = encryptionKey ? new AiCredentialCipher(encryptionKey, provider) : undefined;
  }
  private async statusIn(c: PoolClient, actor: Actor) {
    const row = (
      await c.query<{
        configured: boolean;
        version: number;
        updated_at: Date;
        approved_project_id: string | null;
      }>(
        'SELECT encrypted_key IS NOT NULL AS configured,version,updated_at,approved_project_id FROM ai_credentials WHERE organization_id=$1 AND provider=$2',
        [actor.organizationId, this.provider],
      )
    ).rows[0];
    const projectScoped =
      this.provider === 'gemini' && !this.projects.identity.config.localWorkspace;
    return {
      configured: row?.configured ?? false,
      version: row?.version ?? 0,
      updatedAt: row?.updated_at ?? null,
      storageAvailable: !!this.cipher,
      verification: 'not_checked' as const,
      ...(projectScoped ? { projectId: row?.approved_project_id ?? null } : {}),
    };
  }
  status(actor: Actor) {
    return this.projects.run(actor, async (c) => {
      await this.projects.identity.requireAdministrator(actor, c);
      return this.statusIn(c, actor);
    });
  }
  save(actor: Actor, key: unknown, expectedVersion: number, projectId?: string) {
    return this.change(actor, key, expectedVersion, false, projectId);
  }
  remove(actor: Actor, expectedVersion: number) {
    return this.change(actor, undefined, expectedVersion, true);
  }
  private change(
    actor: Actor,
    key: unknown,
    expectedVersion: number,
    remove: boolean,
    projectId?: string,
  ) {
    const scopedProjectId = this.projects.identity.config.localWorkspace ? undefined : projectId;
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.identity.requireAdministrator(actor, c);
        if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0)
          throw new IdentityError(422, 'AI_CREDENTIAL_VERSION_INVALID');
        let encrypted: string | null = null;
        if (!remove) {
          if (!this.cipher) throw new IdentityError(503, 'AI_CREDENTIAL_STORAGE_UNAVAILABLE');
          const normalized = typeof key === 'string' ? key.trim() : '';
          const valid =
            this.provider === 'gemini'
              ? normalized.length <= 1024 && /^(?:AQ\.)?[A-Za-z0-9_-]{20,}$/.test(normalized)
              : /^sk-[A-Za-z0-9_-]{20,1020}$/.test(normalized);
          if (!valid)
            throw new IdentityError(
              422,
              this.provider === 'gemini' ? 'GEMINI_API_KEY_INVALID' : 'OPENAI_API_KEY_INVALID',
            );
          if (this.provider === 'gemini' && !this.projects.identity.config.localWorkspace) {
            if (!scopedProjectId) throw new IdentityError(422, 'GEMINI_PROJECT_REQUIRED');
            await this.projects.loadActive(c, actor, scopedProjectId, 'projects.manage', true);
          }
          encrypted = this.cipher.seal(normalized, actor.organizationId);
        }
        await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,96))', [
          actor.organizationId,
        ]);
        const current = await this.statusIn(c, actor);
        if (current.version !== expectedVersion)
          throw new IdentityError(409, 'AI_CREDENTIAL_VERSION_CONFLICT');
        await c.query(
          'INSERT INTO ai_credentials(organization_id,encrypted_key,version,updated_by,provider,approved_project_id) VALUES($1,$2,1,$3,$4,$5) ON CONFLICT(organization_id,provider) DO UPDATE SET encrypted_key=$2,version=ai_credentials.version+1,updated_by=$3,updated_at=clock_timestamp(),approved_project_id=$5',
          [
            actor.organizationId,
            encrypted,
            actor.userId,
            this.provider,
            remove ? null : (scopedProjectId ?? null),
          ],
        );
        if (this.provider === 'gemini' && scopedProjectId && !remove) {
          const principal = this.projects.principal(actor);
          const scope = { organizationId: actor.organizationId, projectId: scopedProjectId };
          if (!(await this.projects.access.check(principal, 'ai.run', scope))) {
            await this.projects.access.create(actor, {
              principalKind: 'user',
              principalId: actor.userId,
              action: 'ai.run',
              effect: 'allow',
              scope: { projectId: scopedProjectId },
              expiresAt: null,
            });
            await this.projects.access.require(c, principal, 'ai.run', scope);
          }
          await c.query(
            "INSERT INTO ai_budgets(organization_id,project_id,currency,limit_micros) VALUES($1,$2,'USD',1250000) ON CONFLICT(organization_id,project_id) DO NOTHING",
            [actor.organizationId, scopedProjectId],
          );
        }
        return this.statusIn(c, actor);
      },
    );
  }
  /** Server-side use only. No HTTP route returns this value. */
  loadForGeneration(actor: Actor, projectId: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.loadActive(c, actor, projectId, 'ai.run');
      if (!this.cipher) throw new IdentityError(503, 'AI_CREDENTIAL_STORAGE_UNAVAILABLE');
      const row = (
        await c.query<{ encrypted_key: string | null; approved_project_id: string | null }>(
          'SELECT encrypted_key,approved_project_id FROM ai_credentials WHERE organization_id=$1 AND provider=$2',
          [actor.organizationId, this.provider],
        )
      ).rows[0];
      if (
        this.provider === 'gemini' &&
        !this.projects.identity.config.localWorkspace &&
        row?.approved_project_id !== projectId
      )
        throw new IdentityError(403, 'GEMINI_PROJECT_NOT_APPROVED');
      if (!row?.encrypted_key)
        throw new IdentityError(
          409,
          this.provider === 'gemini' ? 'GEMINI_KEY_UNAVAILABLE' : 'OPENAI_API_KEY_REQUIRED',
        );
      try {
        return this.cipher.open(row.encrypted_key, actor.organizationId);
      } catch {
        throw new IdentityError(503, 'AI_CREDENTIAL_DECRYPT_FAILED');
      }
    });
  }
}
