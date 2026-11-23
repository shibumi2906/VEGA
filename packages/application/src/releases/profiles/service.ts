import { randomUUID } from 'node:crypto';
import {
  productionProfileIssues,
  canonicalJson,
  contentHash,
  type ProductionProfile,
} from '@vega/domain';
import { Rights } from '../../rights/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
interface ProfileRow {
  id: string;
  profile_id: string;
  version: number;
  document: ProductionProfile;
  canonical_hash: string;
}
export class ProductionProfiles {
  constructor(readonly rights: Rights) {}
  get projects() {
    return this.rights.uploads.projects;
  }
  save(
    actor: Actor,
    projectId: string,
    input: { document: ProductionProfile; profileId?: string; expectedVersion: number },
  ) {
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.loadActive(c, actor, projectId, 'works.write', true);
        let checks;
        try {
          checks = productionProfileIssues(input.document);
        } catch {
          throw new IdentityError(422, 'PRODUCTION_PROFILE_SCHEMA');
        }
        const evidence = input.document.printer.evidenceAssetVersionId;
        if (evidence) {
          const asset = await this.rights.version(c, actor, evidence);
          if (asset.project_id !== projectId)
            throw new IdentityError(422, 'PRINTER_PROFILE_SCOPE_INVALID');
          const upload = await this.rights.uploads.load(c, actor, asset.upload_id);
          if (upload.state !== 'clean')
            throw new IdentityError(409, 'PRINTER_PROFILE_CLEAN_REQUIRED');
        }
        const profileId = input.profileId ?? randomUUID(),
          prior = (
            await c.query<ProfileRow>(
              'SELECT * FROM production_profile_versions WHERE organization_id=$1 AND project_id=$2 AND profile_id=$3 ORDER BY version DESC LIMIT 1',
              [actor.organizationId, projectId, profileId],
            )
          ).rows[0];
        if ((prior?.version ?? 0) !== input.expectedVersion || (input.profileId && !prior))
          throw new IdentityError(412, 'PRODUCTION_PROFILE_VERSION_CONFLICT');
        const bytes = canonicalJson(input.document);
        if (Buffer.byteLength(bytes) > 64000)
          throw new IdentityError(422, 'PRODUCTION_PROFILE_SIZE_LIMIT');
        const id = randomUUID(),
          hash = contentHash(bytes),
          version = (prior?.version ?? 0) + 1;
        await c.query(
          'INSERT INTO production_profile_versions(id,organization_id,project_id,profile_id,version,document,canonical_hash,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
          [id, actor.organizationId, projectId, profileId, version, bytes, hash, actor.userId],
        );
        return { id, profileId, version, hash, ...checks };
      },
    );
  }
  get(actor: Actor, projectId: string, id: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      const row = (
        await c.query<ProfileRow>(
          'SELECT * FROM production_profile_versions WHERE organization_id=$1 AND project_id=$2 AND id=$3',
          [actor.organizationId, projectId, id],
        )
      ).rows[0];
      if (!row) throw new IdentityError(404, 'PRODUCTION_PROFILE_NOT_FOUND');
      return { ...row, ...productionProfileIssues(row.document) };
    });
  }
  list(actor: Actor, projectId: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      const rows = (
        await c.query<ProfileRow>(
          'SELECT * FROM production_profile_versions WHERE organization_id=$1 AND project_id=$2 ORDER BY created_at DESC LIMIT 100',
          [actor.organizationId, projectId],
        )
      ).rows;
      return {
        items: rows.map((row) => ({
          id: row.id,
          version: row.version,
          label: row.document.label,
          purpose: row.document.testPrint
            ? 'test-print'
            : row.document.digitalImage
              ? 'digital-image'
              : row.document.kind,
          ...productionProfileIssues(row.document),
        })),
      };
    });
  }
}
