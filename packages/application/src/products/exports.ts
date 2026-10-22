import {
  canonicalJson,
  contentHash,
  productIssues,
  rightsBlockers,
  type LicenseTerms,
} from '@vega/domain';
import { Products } from './service.js';
import {
  ComicExports,
  type StudioExportDocument,
  type StudioRenderer,
} from '../comics/exports/service.js';
import { Comics } from '../comics/service.js';
import type { VisualBibles } from '../visual/bible.js';
import { digest } from '../assets/service.js';
import { IdentityError, type Actor } from '../identity/service.js';
export class ProductExports {
  readonly artifacts: ComicExports;
  constructor(
    readonly products: Products,
    bibles: VisualBibles,
    renderer?: StudioRenderer,
  ) {
    this.artifacts = new ComicExports(new Comics(bibles), renderer);
  }
  create(actor: Actor, projectId: string, id: string, format: string) {
    return this.products.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.products.projects.loadActive(c, actor, projectId, 'works.export', true);
        if (!['svg', 'png', 'pdf'].includes(format))
          throw new IdentityError(422, 'PRODUCT_EXPORT_FORMAT_INVALID');
        const row = await this.products.get(actor, projectId, id),
          issues = productIssues(row.document);
        if (issues.length) throw new IdentityError(409, 'PRODUCT_PREFLIGHT_BLOCKED');
        if (row.document.profile.icc !== 'sRGB')
          throw new IdentityError(409, 'PRODUCT_ICC_UNSUPPORTED');
        const resources: StudioExportDocument['resources'] = [];
        for (const versionId of new Set(
          row.document.objects.filter((o) => o.kind === 'image').map((o) => o.assetVersionId!),
        )) {
          const asset = await this.products.rights.version(c, actor, versionId),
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
            throw new IdentityError(409, 'PRODUCT_RIGHTS_BLOCKED');
          const upload = await this.products.rights.uploads.downloadable(actor, asset.upload_id),
            bytes = await this.products.rights.uploads.storage.get(upload.final_key!);
          if (upload.mime !== 'image/png' || digest(bytes) !== upload.expected_hash)
            throw new IdentityError(409, 'PRODUCT_RESOURCE_INVALID');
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
          kind: 'product',
          artifactType: 'production',
          sourceId: id,
          sourceHash: row.canonical_hash,
          content: row.document,
          languageLayerId: null,
          resources,
          artworkHash: contentHash(canonicalJson(row.document.objects)),
        };
        if (Buffer.byteLength(JSON.stringify(document)) > 12000000)
          throw new IdentityError(422, 'STUDIO_EXPORT_SIZE_LIMIT');
        return this.artifacts.enqueue(c, actor, projectId, document, format);
      },
    );
  }
}
