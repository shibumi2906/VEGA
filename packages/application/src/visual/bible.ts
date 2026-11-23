import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  contentHash,
  validateBible,
  rightsBlockers,
  type VisualBible,
  type LicenseTerms,
} from '@vega/domain';
import type { PoolClient } from '@vega/persistence';
import { Rights } from '../rights/service.js';
import { IdentityError, type Actor } from '../identity/service.js';
export class VisualBibles {
  constructor(readonly rights: Rights) {}
  get projects() {
    return this.rights.uploads.projects;
  }
  async blockers(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    document: VisualBible,
    ai = false,
  ) {
    const blockers: { assetVersionId: string; code: string }[] = [];
    for (const ref of document.boards.flatMap((b) => b.refs)) {
      const version = await this.rights.version(c, actor, ref.assetVersionId);
      if (version.project_id !== projectId)
        throw new IdentityError(422, 'VISUAL_REF_SCOPE_INVALID');
      const upload = await this.rights.uploads.load(c, actor, version.upload_id);
      if (upload.state !== 'clean')
        blockers.push({ assetVersionId: ref.assetVersionId, code: 'ASSET_NOT_CLEAN' });
      const license = ref.licenseVersionId
        ? (
            await c.query<{ terms: LicenseTerms }>(
              'SELECT terms FROM license_versions WHERE organization_id=$1 AND project_id=$2 AND asset_version_id=$3 AND id=$4',
              [actor.organizationId, projectId, ref.assetVersionId, ref.licenseVersionId],
            )
          ).rows[0]
        : null;
      for (const code of rightsBlockers(license?.terms ?? null, {
        territory: '*',
        channel: 'visual',
        ai,
        at: new Date().toISOString(),
      }))
        blockers.push({ assetVersionId: ref.assetVersionId, code });
    }
    if (
      document.canonSnapshotId &&
      !(
        await c.query(
          'SELECT 1 FROM canon_approvals WHERE organization_id=$1 AND project_id=$2 AND snapshot_id=$3',
          [actor.organizationId, projectId, document.canonSnapshotId],
        )
      ).rowCount
    )
      throw new IdentityError(422, 'VISUAL_APPROVED_CANON_REQUIRED');
    return blockers;
  }
  save(
    actor: Actor,
    projectId: string,
    input: { document: VisualBible; bibleId?: string; expectedVersion: number },
  ) {
    validateBible(input.document);
    return this.projects.run(actor, async (c) => {
      await this.projects.loadActive(c, actor, projectId, 'works.write', true);
      const bibleId = input.bibleId ?? randomUUID();
      const previous = Number(
        (
          await c.query(
            'SELECT coalesce(max(version),0) n FROM visual_bibles WHERE organization_id=$1 AND project_id=$2 AND bible_id=$3',
            [actor.organizationId, projectId, bibleId],
          )
        ).rows[0].n,
      );
      if (previous !== input.expectedVersion)
        throw new IdentityError(412, 'VISUAL_BIBLE_VERSION_CONFLICT');
      if (input.bibleId && !previous) throw new IdentityError(404, 'VISUAL_BIBLE_NOT_FOUND');
      const blockers = await this.blockers(c, actor, projectId, input.document),
        id = randomUUID(),
        hash = contentHash(canonicalJson(input.document));
      await c.query(
        'INSERT INTO visual_bibles(id,organization_id,project_id,bible_id,version,document,canonical_hash,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          id,
          actor.organizationId,
          projectId,
          bibleId,
          previous + 1,
          JSON.stringify(input.document),
          hash,
          actor.userId,
        ],
      );
      return { id, bibleId, version: previous + 1, hash, blockers };
    });
  }
  async load(c: PoolClient, actor: Actor, projectId: string, id: string) {
    await this.projects.load(c, actor, projectId, 'works.read');
    const row = (
      await c.query<{
        id: string;
        bible_id: string;
        version: number;
        document: VisualBible;
        canonical_hash: string;
        approved: boolean;
      }>(
        'SELECT b.*,EXISTS(SELECT 1 FROM visual_bible_approvals a WHERE a.bible_version_id=b.id) approved FROM visual_bibles b WHERE b.organization_id=$1 AND b.project_id=$2 AND b.id=$3',
        [actor.organizationId, projectId, id],
      )
    ).rows[0];
    if (!row) throw new IdentityError(404, 'VISUAL_BIBLE_NOT_FOUND');
    return { ...row, blockers: await this.blockers(c, actor, projectId, row.document) };
  }
  get(actor: Actor, projectId: string, id: string) {
    return this.projects.run(actor, (c) => this.load(c, actor, projectId, id));
  }
  list(actor: Actor, projectId: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      return {
        items: (
          await c.query(
            `SELECT b.id,b.bible_id,b.version,b.document->>'title' title,
              EXISTS(SELECT 1 FROM visual_bible_approvals a WHERE a.bible_version_id=b.id
                AND a.organization_id=b.organization_id AND a.project_id=b.project_id) approved
              FROM visual_bibles b WHERE b.organization_id=$1 AND b.project_id=$2
              ORDER BY b.created_at DESC LIMIT 100`,
            [actor.organizationId, projectId],
          )
        ).rows,
      };
    });
  }
  approve(actor: Actor, projectId: string, id: string, hash: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.requireApprover(c, actor, projectId);
      const row = await this.load(c, actor, projectId, id);
      if (row.canonical_hash !== hash) throw new IdentityError(412, 'VISUAL_HASH_CONFLICT');
      if (row.blockers.length) throw new IdentityError(409, 'VISUAL_RIGHTS_BLOCKED');
      await c.query(
        'INSERT INTO visual_bible_approvals(organization_id,project_id,bible_version_id,actor_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
        [actor.organizationId, projectId, id, actor.userId],
      );
      return { id, approved: true };
    });
  }
}
