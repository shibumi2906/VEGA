import type { PoolClient } from '@vega/persistence';
import { canonicalJson, contentHash, rightsBlockers, type LicenseTerms } from '@vega/domain';
import { LayoutRenderer } from '@vega/platform';
import { Layouts } from './service.js';
import { Comics } from '../comics/service.js';
import {
  ComicExports,
  type StudioRenderer,
  type LayoutExportDocument,
} from '../comics/exports/service.js';
import type { VisualBibles } from '../visual/bible.js';
import { digest } from '../assets/service.js';
import { IdentityError, type Actor } from '../identity/service.js';
export class LayoutExports {
  readonly artifacts: ComicExports;
  constructor(
    readonly layouts: Layouts,
    bibles: VisualBibles,
    renderer?: StudioRenderer,
  ) {
    this.artifacts = new ComicExports(new Comics(bibles), renderer);
  }
  create(actor: Actor, projectId: string, id: string, format: string) {
    return this.layouts.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.layouts.projects.loadActive(c, actor, projectId, 'works.export', true);
        if (!['pdf', 'json'].includes(format)) throw new IdentityError(422, 'LAYOUT_EXPORT_FORMAT');
        const document = await this.prepare(c, actor, projectId, id);
        if (Buffer.byteLength(JSON.stringify(document)) > 12000000)
          throw new IdentityError(422, 'LAYOUT_EXPORT_SIZE_LIMIT');
        return await this.artifacts.enqueue(c, actor, projectId, document, format);
      },
    );
  }
  async prepare(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    id: string,
  ): Promise<LayoutExportDocument> {
    const row = await this.layouts.get(actor, projectId, id),
      resources: LayoutExportDocument['resources'] = [],
      images: Record<string, string> = {};
    for (const resource of Object.values(row.resources)) {
      const asset = await this.layouts.rights.version(c, actor, resource.assetVersionId),
        license = (
          await c.query<{ id: string; terms: LicenseTerms }>(
            'SELECT id,terms FROM license_versions WHERE organization_id=$1 AND project_id=$2 AND asset_version_id=$3 ORDER BY version DESC LIMIT 1',
            [actor.organizationId, projectId, asset.id],
          )
        ).rows[0];
      if (
        rightsBlockers(license?.terms ?? null, {
          territory: '*',
          channel: 'visual',
          ai: false,
          at: new Date().toISOString(),
        }).length
      )
        throw new IdentityError(409, 'LAYOUT_RIGHTS_BLOCKED');
      const upload = await this.layouts.rights.uploads.downloadable(actor, asset.upload_id),
        bytes = await this.layouts.rights.uploads.storage.get(upload.final_key!);
      if (digest(bytes) !== resource.hash) throw new IdentityError(409, 'RESOURCE_HASH_CONFLICT');
      resources.push({
        versionId: asset.id,
        mime: 'image/png',
        bytes: bytes.toString('base64'),
        hash: resource.hash,
        rights: license!.terms,
        licenseVersionId: license!.id,
      });
      images[asset.id] = 'data:image/png;base64,' + bytes.toString('base64');
    }
    const document: LayoutExportDocument = {
      kind: 'layout',
      sourceId: id,
      sourceHash: row.canonical_hash,
      languageLayerId: null,
      artworkHash: contentHash(canonicalJson(row.resources)),
      resources,
      content: {
        document: row.document,
        content: row.content,
        images,
        sourceRefs: row.document.stories.flatMap((s) => s.blocks.map((b) => b.source)),
      },
    };
    return document;
  }
}
export { LayoutRenderer };
