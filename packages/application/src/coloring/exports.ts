import type { PoolClient } from '@vega/persistence';
import {
  canonicalJson,
  contentHash,
  coloringPreflight,
  rightsBlockers,
  type LicenseTerms,
  type ProductionProfile,
} from '@vega/domain';
import { Coloring } from './service.js';
import {
  ComicExports,
  type ColoringExportDocument,
  type StudioRenderer,
} from '../comics/exports/service.js';
import { Comics } from '../comics/service.js';
import type { VisualBibles } from '../visual/bible.js';
import { digest } from '../assets/service.js';
import { IdentityError, type Actor } from '../identity/service.js';
export class ColoringExports {
  readonly artifacts: ComicExports;
  constructor(
    readonly coloring: Coloring,
    bibles: VisualBibles,
    renderer?: StudioRenderer,
  ) {
    this.artifacts = new ComicExports(new Comics(bibles), renderer);
  }
  create(actor: Actor, projectId: string, id: string, format: string, review = '') {
    return this.coloring.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.coloring.projects.loadActive(c, actor, projectId, 'works.export', true);
        if (!['svg', 'png', 'pdf'].includes(format))
          throw new IdentityError(422, 'COLORING_EXPORT_FORMAT_INVALID');
        const document = await this.prepare(c, actor, projectId, id, review);
        if (Buffer.byteLength(JSON.stringify(document)) > 12000000)
          throw new IdentityError(422, 'STUDIO_EXPORT_SIZE_LIMIT');
        return await this.artifacts.enqueue(c, actor, projectId, document, format);
      },
    );
  }
  async prepare(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    id: string,
    review: string,
    profile?: ProductionProfile,
  ): Promise<ColoringExportDocument> {
    const row = await this.coloring.get(actor, projectId, id);
    const content = structuredClone(row.document);
    if (profile) {
      content.profile.marginMm = Math.max(content.profile.marginMm, profile.size.safeMm!);
      content.profile.minLineMm = Math.max(content.profile.minLineMm, profile.minLineMm!);
      content.profile.sides = profile.testPrint?.blankBacks ? 'one' : 'two';
    }
    const issues = coloringPreflight(content);
    const manual = issues.filter((i) =>
      ['GEOMETRY_REVIEW_REQUIRED', 'RASTER_REGION_REVIEW_REQUIRED'].includes(i.code),
    );
    if (issues.length !== manual.length)
      throw new IdentityError(
        409,
        profile
          ? 'COLORING_PREFLIGHT_' + issues.find((issue) => !manual.includes(issue))!.code
          : 'COLORING_PREFLIGHT_BLOCKED',
      );
    if (manual.length) {
      await this.coloring.projects.requireApprover(c, actor, projectId);
      await this.coloring.projects.load(c, actor, projectId, 'works.approve');
      if (!review.trim() || review.length > 2000)
        throw new IdentityError(409, 'COLORING_GEOMETRY_REVIEW_REQUIRED');
    }
    const resources: ColoringExportDocument['resources'] = [];
    for (const versionId of new Set(row.document.overlays.map((o) => o.assetVersionId))) {
      const asset = await this.coloring.rights.version(c, actor, versionId),
        license = (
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
        throw new IdentityError(409, 'COLORING_RIGHTS_BLOCKED');
      const upload = await this.coloring.rights.uploads.downloadable(actor, asset.upload_id),
        bytes = await this.coloring.rights.uploads.storage.get(upload.final_key!);
      if (upload.mime !== 'image/png' || digest(bytes) !== upload.expected_hash)
        throw new IdentityError(409, 'COLORING_RESOURCE_INVALID');
      resources.push({
        versionId,
        mime: upload.mime,
        bytes: bytes.toString('base64'),
        hash: upload.expected_hash,
        rights: license!.terms,
        licenseVersionId: license!.id,
      });
    }
    const document: ColoringExportDocument = {
      kind: 'coloring',
      sourceId: id,
      sourceHash: row.canonical_hash,
      content,
      languageLayerId: null,
      resources,
      artworkHash: contentHash(
        canonicalJson({ objects: row.document.objects, overlays: row.document.overlays }),
      ),
      ...(manual.length
        ? { review: { actorId: actor.userId, reason: review, issues: manual } }
        : {}),
    };
    return document;
  }
}
