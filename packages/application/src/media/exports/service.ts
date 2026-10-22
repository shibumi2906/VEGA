import {
  canonicalJson,
  contentHash,
  mediaPreflight,
  rightsBlockers,
  type LicenseTerms,
} from '@vega/domain';
import { MediaTimelines } from '../timeline.js';
import { Storyboards } from '../../storyboard/service.js';
import {
  ComicExports,
  type StudioRenderer,
  type StudioExportDocument,
} from '../../comics/exports/service.js';
import { Comics } from '../../comics/service.js';
import { VisualBibles } from '../../visual/bible.js';
import { IdentityError, type Actor } from '../../identity/service.js';
export class MediaExports {
  readonly artifacts: ComicExports;
  constructor(
    readonly timelines: MediaTimelines,
    renderer?: StudioRenderer,
  ) {
    this.artifacts = new ComicExports(
      new Comics(new VisualBibles(timelines.sources.rights)),
      renderer,
    );
  }
  create(actor: Actor, projectId: string, id: string, format: string) {
    return this.timelines.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.timelines.projects.loadActive(c, actor, projectId, 'works.export', true);
        if (!['mp4', 'vtt', 'srt', 'json'].includes(format))
          throw new IdentityError(422, 'MEDIA_EXPORT_FORMAT');
        const row = await this.timelines.get(actor, projectId, id);
        if (mediaPreflight(row.document).length || row.storyboardStale.length)
          throw new IdentityError(409, 'MEDIA_PREFLIGHT_BLOCKED');
        const sourceVersions: Record<string, string> = {},
          resources: StudioExportDocument['resources'] = [];
        for (const t of row.document.tracks)
          for (const clip of t.clips) {
            if (clip.sourceId)
              sourceVersions[clip.sourceId] = (
                await this.timelines.sources.get(actor, projectId, clip.sourceId)
              ).original_version_id;
          }
        const versions = new Set([
          ...Object.values(sourceVersions),
          ...row.document.tracks.flatMap((t) =>
            t.clips.flatMap((c) => (c.imageVersionId ? [c.imageVersionId] : [])),
          ),
        ]);
        for (const versionId of versions) {
          const master = await this.timelines.sources.master(actor, projectId, versionId),
            license = (
              await c.query<{ id: string; terms: LicenseTerms }>(
                'SELECT id,terms FROM license_versions WHERE organization_id=$1 AND project_id=$2 AND asset_version_id=$3 ORDER BY version DESC LIMIT 1',
                [actor.organizationId, projectId, versionId],
              )
            ).rows[0];
          if (
            rightsBlockers(license?.terms ?? null, {
              territory: '*',
              channel: 'media',
              ai: false,
              at: new Date().toISOString(),
            }).length
          )
            throw new IdentityError(409, 'MEDIA_RIGHTS_BLOCKED');
          resources.push({
            versionId,
            mime: master.mime,
            bytes: master.bytes.toString('base64'),
            hash: master.hash,
            licenseVersionId: license!.id,
            rights: license!.terms,
          });
        }
        const board = row.document.storyboardRevisionId
          ? await new Storyboards(this.timelines.sources.rights).get(
              actor,
              projectId,
              row.document.storyboardRevisionId,
            )
          : null;
        const content = {
          timeline: row.document,
          profile: 'h264-aac-720p-v1' as const,
          sourceVersions,
          sourceRefs: board?.document.panels.map((p) => p.source) ?? [],
        };
        const document: StudioExportDocument = {
          kind: 'media',
          sourceId: id,
          sourceHash: row.canonical_hash,
          content,
          languageLayerId: null,
          resources,
          artworkHash: contentHash(canonicalJson(resources.map((r) => r.hash))),
        };
        if (Buffer.byteLength(JSON.stringify(document)) > 12000000)
          throw new IdentityError(422, 'STUDIO_EXPORT_SIZE_LIMIT');
        return this.artifacts.enqueue(c, actor, projectId, document, format);
      },
    );
  }
}
