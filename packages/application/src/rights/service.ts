import { randomUUID } from 'node:crypto';
import {
  validateLicense,
  rightsBlockers,
  type LicenseTerms,
  type UsageContext,
} from '@vega/domain';
import type { Actor } from '../identity/service.js';
import { IdentityError } from '../identity/service.js';
import { Assets } from '../assets/service.js';
import type { PoolClient } from '@vega/persistence';
export class Rights {
  constructor(readonly uploads: Assets) {}
  async version(c: PoolClient, actor: Actor, id: string, write = false) {
    const r = (
      await c.query<{ id: string; asset_id: string; project_id: string; upload_id: string }>(
        'SELECT * FROM asset_versions WHERE id=$1 AND organization_id=$2',
        [id, actor.organizationId],
      )
    ).rows[0];
    if (!r) throw new IdentityError(404, 'ASSET_VERSION_NOT_FOUND');
    await this.uploads.projects.load(c, actor, r.project_id, write ? 'works.write' : 'works.read');
    return r;
  }
  async addAsset(
    actor: Actor,
    uploadId: string,
    name: string,
    provenance: Record<string, unknown>,
    assetId?: string,
  ) {
    if (
      !name.trim() ||
      name.length > 200 ||
      !provenance ||
      Array.isArray(provenance) ||
      typeof provenance !== 'object'
    )
      throw new IdentityError(422, 'ASSET_INVALID');
    return this.uploads.projects.run(actor, async (c) => {
      const upload = await this.uploads.load(c, actor, uploadId, true);
      if (upload.state !== 'clean') throw new IdentityError(409, 'ASSET_NOT_CLEAN');
      let version = 1;
      const id = assetId ?? randomUUID();
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,37))', [id]);
      if (assetId) {
        const a = await c.query(
          'SELECT id FROM assets WHERE id=$1 AND organization_id=$2 AND project_id=$3',
          [id, actor.organizationId, upload.project_id],
        );
        if (!a.rowCount) throw new IdentityError(404, 'ASSET_NOT_FOUND');
        version =
          Number(
            (await c.query('SELECT max(version) AS n FROM asset_versions WHERE asset_id=$1', [id]))
              .rows[0].n,
          ) + 1;
      } else
        await c.query(
          'INSERT INTO assets(id,organization_id,project_id,name) VALUES($1,$2,$3,$4)',
          [id, actor.organizationId, upload.project_id, name.trim()],
        );
      const versionId = randomUUID();
      await c.query(
        'INSERT INTO asset_versions(id,organization_id,project_id,asset_id,upload_id,version,provenance) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [
          versionId,
          actor.organizationId,
          upload.project_id,
          id,
          uploadId,
          version,
          JSON.stringify(provenance),
        ],
      );
      return { id, versionId, version };
    });
  }
  async license(actor: Actor, versionId: string, terms: LicenseTerms, evidenceId?: string) {
    try {
      validateLicense(terms);
    } catch {
      throw new IdentityError(422, 'LICENSE_INVALID');
    }
    return this.uploads.projects.run(actor, async (c) => {
      const v = await this.version(c, actor, versionId, true);
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,37))', [v.asset_id]);
      if (evidenceId) {
        const e = await this.version(c, actor, evidenceId);
        if (e.project_id !== v.project_id) throw new IdentityError(422, 'EVIDENCE_SCOPE_INVALID');
      }
      const version = Number(
        (
          await c.query(
            'SELECT coalesce(max(version),0)+1 AS n FROM license_versions WHERE asset_version_id=$1',
            [versionId],
          )
        ).rows[0].n,
      );
      const id = randomUUID();
      await c.query(
        'INSERT INTO license_versions(id,organization_id,project_id,asset_version_id,version,terms,evidence_version_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [
          id,
          actor.organizationId,
          v.project_id,
          versionId,
          version,
          JSON.stringify(terms),
          evidenceId ?? null,
        ],
      );
      return { id, version };
    });
  }
  async list(actor: Actor, projectId: string, search = '') {
    return this.uploads.projects.run(actor, async (c) => {
      await this.uploads.projects.load(c, actor, projectId, 'works.read');
      return {
        items: (
          await c.query(
            `SELECT a.id,a.name,v.id AS "versionId",v.version,v.provenance,v.upload_id AS "uploadId",u.state,u.filename,u.mime,(SELECT coalesce(jsonb_agg(l ORDER BY l.version),'[]'::jsonb) FROM license_versions l WHERE l.asset_version_id=v.id) AS licenses FROM assets a JOIN asset_versions v ON v.asset_id=a.id JOIN asset_uploads u ON u.id=v.upload_id WHERE a.organization_id=$1 AND a.project_id=$2 AND a.name ILIKE $3 ORDER BY a.name,v.version DESC LIMIT 200`,
            [actor.organizationId, projectId, '%' + search.slice(0, 100) + '%'],
          )
        ).rows,
      };
    });
  }
  async usage(
    actor: Actor,
    versionId: string,
    workId: string,
    revisionId: string,
    context: UsageContext,
    licenseId: string | null,
  ) {
    if (
      !context ||
      !context.territory?.trim() ||
      !context.channel?.trim() ||
      typeof context.ai !== 'boolean' ||
      !Number.isFinite(Date.parse(context.at))
    )
      throw new IdentityError(422, 'USAGE_INVALID');
    return this.uploads.projects.run(actor, async (c) => {
      const v = await this.version(c, actor, versionId, true);
      await this.uploads.projects.access.require(
        c,
        this.uploads.projects.principal(actor),
        'works.write',
        { organizationId: actor.organizationId, projectId: v.project_id, workId },
      );
      let terms: LicenseTerms | null = null;
      if (licenseId) {
        const l = (
          await c.query<{ terms: LicenseTerms }>(
            'SELECT terms FROM license_versions WHERE id=$1 AND asset_version_id=$2 AND organization_id=$3',
            [licenseId, versionId, actor.organizationId],
          )
        ).rows[0];
        if (!l) throw new IdentityError(422, 'LICENSE_SCOPE_INVALID');
        terms = l.terms;
      }
      const id = randomUUID();
      await c.query(
        'INSERT INTO usage_links(id,organization_id,project_id,asset_version_id,license_version_id,work_id,revision_id,context) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          id,
          actor.organizationId,
          v.project_id,
          versionId,
          licenseId,
          workId,
          revisionId,
          JSON.stringify(context),
        ],
      );
      const blockers = rightsBlockers(terms, context);
      return { id, releaseAllowed: blockers.length === 0, blockers };
    });
  }
}
