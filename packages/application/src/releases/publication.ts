import {
  canonicalJson,
  contentHash,
  rightsBlockers,
  type LicenseTerms,
  type ProductionProfile,
  type VersionRef,
} from '@vega/domain';
import type { PoolClient } from '@vega/persistence';
import { ColoringExports } from '../coloring/exports.js';
import { Coloring } from '../coloring/service.js';
import {
  ComicExports,
  type ColoringExportDocument,
  type ComicExportDocument,
  type LayoutExportDocument,
  type StudioExportDocument,
} from '../comics/exports/service.js';
import { Comics } from '../comics/service.js';
import { IdentityError, type Actor } from '../identity/service.js';
import { LayoutExports } from '../layout/exports.js';
import { Layouts } from '../layout/service.js';
import type { VisualBibles } from '../visual/bible.js';
import { ImageEdits } from '../visual/edits.js';
import { ProductionProfiles } from './profiles/service.js';

type Crop = { x: number; y: number; width: number; height: number };
export type PublicationRequest = {
  profileId: string;
  coverId?: string;
} & (
  | { kind: 'book'; sourceId: string }
  | { kind: 'coloring'; pageIds: string[]; review?: string }
  | { kind: 'comic'; sourceId: string; languageLayerId: string | null }
  | { kind: 'image'; sourceId: string; crop?: Crop }
);
export interface PublicationContent {
  product: PublicationRequest['kind'];
  profile: ProductionProfile;
  profileId: string;
  profileHash: string;
  parts: (ComicExportDocument | ColoringExportDocument | LayoutExportDocument)[];
  sourceRefs: VersionRef[];
  coverId?: string;
  crop?: Crop;
}

export class Publications {
  readonly artifacts: ComicExports;
  readonly layouts: LayoutExports;
  readonly coloring: ColoringExports;
  readonly profiles: ProductionProfiles;
  constructor(readonly bibles: VisualBibles) {
    this.artifacts = new ComicExports(new Comics(bibles));
    this.layouts = new LayoutExports(new Layouts(bibles.rights), bibles);
    this.coloring = new ColoringExports(new Coloring(bibles.rights), bibles);
    this.profiles = new ProductionProfiles(bibles.rights);
  }

  private async layout(c: PoolClient, actor: Actor, projectId: string, id: string) {
    const layout = await this.layouts.prepare(c, actor, projectId, id);
    const { rows } = await c.query<{ spread_id: string }>(
      'SELECT spread_id FROM layout_spread_approvals WHERE organization_id=$1 AND project_id=$2 AND layout_revision_id=$3 AND canonical_hash=$4',
      [actor.organizationId, projectId, id, layout.sourceHash],
    );
    const approved = new Set(rows.map((r) => r.spread_id));
    if (
      layout.content.document.spreads.some((spread) => !spread.locked || !approved.has(spread.id))
    )
      throw new IdentityError(409, 'PUBLICATION_LAYOUT_APPROVAL_REQUIRED');
    return layout;
  }

  list(actor: Actor, projectId: string) {
    const { projects } = this.bibles;
    return projects.run(actor, async (c) => {
      await projects.load(c, actor, projectId, 'works.export');
      const { rows } = await c.query<{
        id: string;
        project_id: string;
        kind: string;
        product: PublicationRequest['kind'];
        label: string;
        state: string;
        created_at: Date;
      }>(
        `SELECT j.id,j.project_id,j.kind,j.state,j.created_at,s.document->'content'->>'product' product,
           s.document->'content'->'profile'->>'label' label
         FROM studio_exports s JOIN jobs j ON j.id=s.job_id
         WHERE s.organization_id=$1 AND s.project_id=$2 AND s.kind='publication'
         ORDER BY j.created_at DESC LIMIT 50`,
        [actor.organizationId, projectId],
      );
      const items = [];
      for (const row of rows) {
        try {
          await this.artifacts.jobs.authorizeContent(c, actor, row, false);
          items.push(row);
        } catch (error) {
          if (!(error instanceof IdentityError) || error.status !== 403) throw error;
        }
      }
      return { items };
    });
  }

  create(actor: Actor, projectId: string, request: PublicationRequest) {
    const { projects } = this.bibles;
    return projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await projects.loadActive(c, actor, projectId, 'works.export', true);
        await projects.requireApprover(c, actor, projectId);
        const profile = await this.profiles.get(actor, projectId, request.profileId);
        const p = profile.document;
        if (p.kind === 'print' && !p.testPrint)
          throw new IdentityError(409, 'PUBLICATION_PRINTER_QUALIFICATION_REQUIRED');
        if (profile.issues.length || p.media.enabled || p.marks)
          throw new IdentityError(422, 'PUBLICATION_PROFILE_INVALID');
        if (
          request.kind === 'book' || request.kind === 'coloring'
            ? !p.testPrint
            : !p.testPrint &&
              (!p.digitalImage || (request.kind === 'comic' && p.digitalImage.format !== 'png'))
        )
          throw new IdentityError(422, 'PUBLICATION_PROFILE_INCOMPATIBLE');
        if ((request.kind === 'comic' || request.kind === 'image') && request.coverId)
          throw new IdentityError(422, 'PUBLICATION_COVER_UNSUPPORTED');

        const parts: PublicationContent['parts'] = [];
        const resources: StudioExportDocument['resources'] = [];
        const refs: VersionRef[] = [];
        if (request.kind === 'book') {
          if (!request.coverId || request.coverId === request.sourceId)
            throw new IdentityError(422, 'PUBLICATION_BOOK_COVER_REQUIRED');
          parts.push(await this.layout(c, actor, projectId, request.sourceId));
        } else if (request.kind === 'coloring') {
          if (
            request.pageIds.length < 1 ||
            request.pageIds.length > 24 ||
            new Set(request.pageIds).size !== request.pageIds.length
          )
            throw new IdentityError(422, 'PUBLICATION_COLORING_PAGES_INVALID');
          for (const [index, id] of request.pageIds.entries()) {
            try {
              parts.push(
                await this.coloring.prepare(c, actor, projectId, id, request.review ?? '', p),
              );
            } catch (error) {
              if (error instanceof IdentityError && error.code.startsWith('COLORING_'))
                throw new IdentityError(error.status, error.code + '_PAGE_' + (index + 1));
              throw error;
            }
          }
        } else if (request.kind === 'comic') {
          parts.push(
            await this.artifacts.prepare(
              c,
              actor,
              projectId,
              request.sourceId,
              request.languageLayerId,
            ),
          );
        } else {
          const source = await new ImageEdits(this.bibles.rights).source(
            c,
            actor,
            projectId,
            request.sourceId,
          );
          const license = (
            await c.query<{ id: string; terms: LicenseTerms }>(
              'SELECT id,terms FROM license_versions WHERE organization_id=$1 AND project_id=$2 AND asset_version_id=$3 ORDER BY version DESC LIMIT 1',
              [actor.organizationId, projectId, request.sourceId],
            )
          ).rows[0];
          if (
            !license ||
            rightsBlockers(license.terms, {
              territory: '*',
              channel: 'visual',
              ai: false,
              at: new Date().toISOString(),
            }).length
          )
            throw new IdentityError(409, 'PUBLICATION_IMAGE_RIGHTS_BLOCKED');
          resources.push({
            versionId: request.sourceId,
            mime: 'image/png',
            bytes: source.bytes.toString('base64'),
            hash: source.hash,
            rights: license.terms,
            licenseVersionId: license.id,
          });
        }
        if (request.coverId) parts.push(await this.layout(c, actor, projectId, request.coverId));
        for (const part of parts) {
          for (const resource of part.resources)
            if (!resources.some((prior) => prior.versionId === resource.versionId))
              resources.push(resource);
          if (part.kind === 'layout') refs.push(...part.content.sourceRefs);
          if (part.kind === 'comic')
            refs.push(...(part.content.panelSources ?? []).map((entry) => entry.source));
        }
        for (const ref of refs)
          if (ref.kind === 'revision' || ref.kind === 'director')
            await projects.access.require(c, projects.principal(actor), 'works.export', {
              organizationId: actor.organizationId,
              projectId,
              workId: ref.workId,
            });
        const content: PublicationContent = {
          product: request.kind,
          profile: p,
          profileId: profile.id,
          profileHash: profile.canonical_hash,
          parts: parts.map((part) =>
            part.kind === 'layout'
              ? { ...part, resources: [], content: { ...part.content, images: {} } }
              : { ...part, resources: [] },
          ),
          sourceRefs: refs,
          ...(request.coverId ? { coverId: request.coverId } : {}),
          ...(request.kind === 'image' && request.crop ? { crop: request.crop } : {}),
        };
        const sourceId = request.kind === 'coloring' ? request.pageIds[0]! : request.sourceId;
        const sourceHash = contentHash(
          canonicalJson({
            content,
            resources: resources.map(({ versionId, hash }) => ({ versionId, hash })),
          }),
        );
        const document: StudioExportDocument = {
          kind: 'publication',
          sourceId,
          sourceHash,
          content,
          languageLayerId: null,
          artworkHash: contentHash(canonicalJson(resources.map(({ hash }) => hash))),
          resources,
        };
        if (Buffer.byteLength(JSON.stringify(document)) > 12000000)
          throw new IdentityError(422, 'STUDIO_EXPORT_SIZE_LIMIT');
        const prior = (
          await c.query<{ id: string; state: string }>(
            `SELECT j.id,j.state FROM studio_exports s JOIN jobs j ON j.id=s.job_id
           WHERE s.organization_id=$1 AND s.project_id=$2 AND s.kind='publication'
             AND j.input_hash=$3 AND j.state NOT IN ('failed','cancelled','cancel_requested')
           ORDER BY j.created_at DESC LIMIT 1`,
            [actor.organizationId, projectId, contentHash(canonicalJson(document))],
          )
        ).rows[0];
        return prior ?? (await this.artifacts.enqueue(c, actor, projectId, document, 'zip'));
      },
    );
  }
}
