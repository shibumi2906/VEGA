import { randomUUID } from 'node:crypto';
import {
  validateMediaStyle,
  canonicalJson,
  contentHash,
  rightsBlockers,
  type MediaStyleProfile,
  type VideoAdapterInput,
  type LicenseTerms,
} from '@vega/domain';
import { MediaTimelines } from '../timeline.js';
import { IdentityError, type Actor } from '../../identity/service.js';
export class MediaProfiles {
  constructor(readonly timelines: MediaTimelines) {}
  get projects() {
    return this.timelines.projects;
  }
  async references(actor: Actor, projectId: string, d: MediaStyleProfile) {
    try {
      validateMediaStyle(d);
    } catch (e) {
      throw new IdentityError(422, e instanceof Error ? e.message : 'MEDIA_STYLE_INVALID');
    }
    return this.projects.run(actor, async (c) => {
      const sourceRights: VideoAdapterInput['sourceRights'] = [];
      for (const r of d.references) {
        await this.timelines.sources.master(actor, projectId, r.assetVersionId);
        const row = (
          await c.query<{ id: string; terms: LicenseTerms }>(
            'SELECT id,terms FROM license_versions WHERE organization_id=$1 AND project_id=$2 AND asset_version_id=$3 ORDER BY version DESC LIMIT 1',
            [actor.organizationId, projectId, r.assetVersionId],
          )
        ).rows[0];
        if (
          row?.id !== r.licenseVersionId ||
          rightsBlockers(row?.terms ?? null, {
            territory: '*',
            channel: 'media',
            ai: false,
            at: new Date().toISOString(),
          }).length
        )
          throw new IdentityError(409, 'MEDIA_STYLE_RIGHTS_BLOCKED');
        sourceRights.push({
          assetVersionId: r.assetVersionId,
          licenseVersionId: row.id,
          aiAllowed: row.terms.ai,
        });
      }
      return sourceRights;
    });
  }
  save(
    actor: Actor,
    projectId: string,
    input: { document: MediaStyleProfile; documentId?: string; expectedVersion: number },
  ) {
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.loadActive(c, actor, projectId, 'works.write', true);
        await this.references(actor, projectId, input.document);
        const documentId = input.documentId ?? randomUUID(),
          n = Number(
            (
              await c.query(
                'SELECT coalesce(max(version),0) n FROM media_profiles WHERE organization_id=$1 AND project_id=$2 AND document_id=$3',
                [actor.organizationId, projectId, documentId],
              )
            ).rows[0].n,
          );
        if (n !== input.expectedVersion || (input.documentId && !n))
          throw new IdentityError(412, 'MEDIA_STYLE_VERSION_CONFLICT');
        const id = randomUUID(),
          hash = contentHash(canonicalJson(input.document));
        await c.query(
          'INSERT INTO media_profiles(id,organization_id,project_id,document_id,version,document,canonical_hash,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
          [
            id,
            actor.organizationId,
            projectId,
            documentId,
            n + 1,
            JSON.stringify(input.document),
            hash,
            actor.userId,
          ],
        );
        return { id, documentId, version: n + 1, hash };
      },
    );
  }
  get(actor: Actor, projectId: string, id: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      const row = (
        await c.query<{
          id: string;
          document_id: string;
          version: number;
          document: MediaStyleProfile;
          canonical_hash: string;
        }>('SELECT * FROM media_profiles WHERE organization_id=$1 AND project_id=$2 AND id=$3', [
          actor.organizationId,
          projectId,
          id,
        ])
      ).rows[0];
      if (!row) throw new IdentityError(404, 'MEDIA_STYLE_NOT_FOUND');
      return { ...row, sourceRights: await this.references(actor, projectId, row.document) };
    });
  }
  async plan(
    actor: Actor,
    projectId: string,
    id: string,
    timelineRevisionId: string,
  ): Promise<VideoAdapterInput> {
    const profile = await this.get(actor, projectId, id),
      timeline = await this.timelines.get(actor, projectId, timelineRevisionId),
      sourceRights = [...profile.sourceRights];
    for (const track of timeline.document.tracks)
      for (const clip of track.clips) {
        const versionId =
          clip.imageVersionId ??
          (await this.timelines.sources.get(actor, projectId, clip.sourceId!)).original_version_id;
        if (sourceRights.some((r) => r.assetVersionId === versionId)) continue;
        const license = await this.projects.run(
          actor,
          async (c) =>
            (
              await c.query<{ id: string; terms: LicenseTerms }>(
                'SELECT id,terms FROM license_versions WHERE organization_id=$1 AND project_id=$2 AND asset_version_id=$3 ORDER BY version DESC LIMIT 1',
                [actor.organizationId, projectId, versionId],
              )
            ).rows[0],
        );
        if (
          rightsBlockers(license?.terms ?? null, {
            territory: '*',
            channel: 'media',
            ai: false,
            at: new Date().toISOString(),
          }).length
        )
          throw new IdentityError(409, 'MEDIA_STYLE_RIGHTS_BLOCKED');
        sourceRights.push({
          assetVersionId: versionId,
          licenseVersionId: license!.id,
          aiAllowed: license!.terms.ai,
        });
      }
    return {
      schemaVersion: 1,
      profileRevisionId: id,
      profileHash: profile.canonical_hash,
      timelineRevisionId,
      timelineHash: timeline.canonical_hash,
      parameters: profile.document,
      sourceRights,
      realAdapterEnabled: false,
    };
  }
}
