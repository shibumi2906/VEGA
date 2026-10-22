import { canonicalJson, contentHash, rightsBlockers, type LicenseTerms } from '@vega/domain';
import { Storyboards } from './service.js';
import {
  ComicExports,
  type StudioExportDocument,
  type StudioRenderer,
} from '../comics/exports/service.js';
import { Comics } from '../comics/service.js';
import { VisualBibles } from '../visual/bible.js';
import { IdentityError, type Actor } from '../identity/service.js';
import { digest } from '../assets/service.js';
export class StoryboardExports {
  readonly artifacts: ComicExports;
  constructor(
    readonly boards: Storyboards,
    renderer?: StudioRenderer,
  ) {
    this.artifacts = new ComicExports(new Comics(new VisualBibles(boards.rights)), renderer);
  }
  create(actor: Actor, projectId: string, id: string, format: string) {
    return this.boards.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.boards.projects.loadActive(c, actor, projectId, 'works.export', true);
        if (!['pdf', 'csv', 'json', 'editable'].includes(format))
          throw new IdentityError(422, 'STORYBOARD_EXPORT_FORMAT');
        const row = await this.boards.get(actor, projectId, id);
        if (!row.document.panels.length || row.stale.length)
          throw new IdentityError(409, 'STORYBOARD_PREFLIGHT_BLOCKED');
        const resources: StudioExportDocument['resources'] = [];
        for (const versionId of new Set(
          row.document.panels.flatMap((p) => (p.imageVersionId ? [p.imageVersionId] : [])),
        )) {
          const asset = await this.boards.rights.version(c, actor, versionId);
          const license = (
            await c.query<{ id: string; terms: LicenseTerms }>(
              'SELECT id,terms FROM license_versions WHERE organization_id=$1 AND project_id=$2 AND asset_version_id=$3 ORDER BY version DESC LIMIT 1',
              [actor.organizationId, projectId, versionId],
            )
          ).rows[0];
          if (
            asset.project_id !== projectId ||
            rightsBlockers(license?.terms ?? null, {
              territory: '*',
              channel: 'visual',
              ai: false,
              at: new Date().toISOString(),
            }).length
          )
            throw new IdentityError(409, 'STORYBOARD_RIGHTS_BLOCKED');
          const upload = await this.boards.rights.uploads.downloadable(actor, asset.upload_id),
            bytes = await this.boards.rights.uploads.storage.get(upload.final_key!);
          if (upload.mime !== 'image/png' || digest(bytes) !== upload.expected_hash)
            throw new IdentityError(409, 'STORYBOARD_RESOURCE_INVALID');
          resources.push({
            versionId,
            mime: upload.mime,
            bytes: bytes.toString('base64'),
            hash: upload.expected_hash,
            rights: license!.terms,
            licenseVersionId: license!.id,
          });
        }
        const document: StudioExportDocument = {
          kind: 'storyboard',
          content: row.document,
          sourceId: id,
          sourceHash: row.canonical_hash,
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
