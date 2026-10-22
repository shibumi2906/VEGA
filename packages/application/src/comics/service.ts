import { Adaptations } from '../adaptations/service.js';
import { Works } from '../works/service.js';
import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  contentHash,
  validateComic,
  panelCommand,
  comicIssues,
  comicReadingOrder,
  rightsBlockers,
  type ComicDocument,
  type PanelCommand,
  type LicenseTerms,
} from '@vega/domain';
import type { PoolClient } from '@vega/persistence';
import { VisualBibles } from '../visual/bible.js';
import { IdentityError, type Actor } from '../identity/service.js';
interface ComicRow {
  id: string;
  comic_id: string;
  version: number;
  document: ComicDocument;
  canonical_hash: string;
}
export class Comics {
  constructor(readonly bibles: VisualBibles) {}
  get projects() {
    return this.bibles.projects;
  }
  async validate(c: PoolClient, actor: Actor, projectId: string, d: ComicDocument) {
    try {
      validateComic(d);
    } catch {
      throw new IdentityError(422, 'COMIC_DOCUMENT_INVALID');
    }
    for (const mapping of d.panelSources ?? []) {
      const works = new Works(this.projects.pool, this.projects.identity);
      await new Adaptations(works).authorizeRef(c, actor, projectId, mapping.source);
      if (
        mapping.source.kind !== 'revision' ||
        (
          await works.read(
            c,
            { organizationId: actor.organizationId, ...mapping.source },
            mapping.source.revisionId,
          )
        ).hash !== mapping.sourceHash
      )
        throw new IdentityError(422, 'COMIC_SOURCE_HASH_INVALID');
    }
    for (const layer of d.imageLayers) {
      const asset = await this.bibles.rights.version(c, actor, layer.assetVersionId);
      if (asset.project_id !== projectId) throw new IdentityError(422, 'COMIC_ASSET_SCOPE_INVALID');
      const upload = await this.bibles.rights.uploads.load(c, actor, asset.upload_id);
      if (upload.state !== 'clean' || upload.mime !== 'image/png')
        throw new IdentityError(422, 'COMIC_CLEAN_IMAGE_REQUIRED');
      const bible = await this.bibles.load(c, actor, projectId, layer.bibleVersionId);
      if (!bible.approved) throw new IdentityError(422, 'COMIC_APPROVED_STYLE_REQUIRED');
    }
  }
  async load(c: PoolClient, actor: Actor, projectId: string, id: string) {
    await this.projects.load(c, actor, projectId, 'works.read');
    const row = (
      await c.query<ComicRow>(
        'SELECT * FROM comic_documents WHERE organization_id=$1 AND project_id=$2 AND id=$3',
        [actor.organizationId, projectId, id],
      )
    ).rows[0];
    if (!row) throw new IdentityError(404, 'COMIC_NOT_FOUND');
    await this.validate(c, actor, projectId, row.document);
    return row;
  }
  save(
    actor: Actor,
    projectId: string,
    input: { document: ComicDocument; comicId?: string; expectedVersion: number },
  ) {
    return this.projects.run(actor, async (c) => {
      await this.projects.loadActive(c, actor, projectId, 'works.write', true);
      await this.validate(c, actor, projectId, input.document);
      const comicId = input.comicId ?? randomUUID(),
        previous = Number(
          (
            await c.query(
              'SELECT coalesce(max(version),0) n FROM comic_documents WHERE organization_id=$1 AND project_id=$2 AND comic_id=$3',
              [actor.organizationId, projectId, comicId],
            )
          ).rows[0].n,
        );
      if (previous !== input.expectedVersion)
        throw new IdentityError(412, 'COMIC_VERSION_CONFLICT');
      if (input.comicId && !previous) throw new IdentityError(404, 'COMIC_NOT_FOUND');
      const bytes = canonicalJson(input.document);
      if (bytes.length > 8000000) throw new IdentityError(422, 'COMIC_SIZE_LIMIT');
      const id = randomUUID(),
        hash = contentHash(bytes);
      await c.query(
        'INSERT INTO comic_documents(id,organization_id,project_id,comic_id,version,document,canonical_hash,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          id,
          actor.organizationId,
          projectId,
          comicId,
          previous + 1,
          JSON.stringify(input.document),
          hash,
          actor.userId,
        ],
      );
      return { id, comicId, version: previous + 1, hash, issues: comicIssues(input.document) };
    });
  }
  list(actor: Actor, projectId: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      return {
        items: (
          await c.query(
            "SELECT id,comic_id,version,document->>'title' title FROM comic_documents WHERE organization_id=$1 AND project_id=$2 ORDER BY created_at DESC LIMIT 100",
            [actor.organizationId, projectId],
          )
        ).rows,
      };
    });
  }
  imageHash(projectId: string, comicId: string, layer: ComicDocument['imageLayers'][number]) {
    return contentHash(
      canonicalJson({
        projectId,
        comicId,
        id: layer.id,
        assetVersionId: layer.assetVersionId,
        bibleVersionId: layer.bibleVersionId,
      }),
    );
  }
  get(actor: Actor, projectId: string, id: string) {
    return this.projects.run(actor, async (c) => {
      const row = await this.load(c, actor, projectId, id),
        approved = (
          await c.query<{ image_hash: string }>(
            'SELECT image_hash FROM comic_image_approvals WHERE organization_id=$1 AND project_id=$2',
            [actor.organizationId, projectId],
          )
        ).rows;
      return {
        ...row,
        issues: comicIssues(row.document),
        readingOrder: comicReadingOrder(row.document),
        imageLayers: row.document.imageLayers.map((layer) => ({
          ...layer,
          approved: approved.some(
            (a) => a.image_hash === this.imageHash(projectId, row.comic_id, layer),
          ),
        })),
        canEdit: await this.projects.access.check(this.projects.principal(actor), 'works.write', {
          organizationId: actor.organizationId,
          projectId,
        }),
      };
    });
  }
  command(
    actor: Actor,
    projectId: string,
    id: string,
    input: { expectedVersion: number; command: PanelCommand },
  ) {
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.loadActive(c, actor, projectId, 'works.write', true);
        const row = await this.load(c, actor, projectId, id);
        if (row.version !== input.expectedVersion)
          throw new IdentityError(412, 'COMIC_VERSION_CONFLICT');
        let document: ComicDocument;
        try {
          document = panelCommand(row.document, input.command);
        } catch (e) {
          throw new IdentityError(422, e instanceof Error ? e.message : 'COMIC_COMMAND_INVALID');
        }
        return this.save(actor, projectId, {
          document,
          comicId: row.comic_id,
          expectedVersion: input.expectedVersion,
        });
      },
    );
  }
  approveImage(actor: Actor, projectId: string, id: string, layerId: string) {
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.requireApprover(c, actor, projectId);
        await this.projects.access.require(c, this.projects.principal(actor), 'works.approve', {
          organizationId: actor.organizationId,
          projectId,
        });
        const row = await this.load(c, actor, projectId, id),
          layer = row.document.imageLayers.find((l) => l.id === layerId);
        if (!layer) throw new IdentityError(404, 'COMIC_IMAGE_LAYER_NOT_FOUND');
        const license = (
          await c.query<{ terms: LicenseTerms }>(
            'SELECT terms FROM license_versions WHERE organization_id=$1 AND project_id=$2 AND asset_version_id=$3 ORDER BY version DESC LIMIT 1',
            [actor.organizationId, projectId, layer.assetVersionId],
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
          throw new IdentityError(409, 'COMIC_IMAGE_RIGHTS_BLOCKED');
        await c.query(
          'INSERT INTO comic_image_approvals(organization_id,project_id,document_id,image_hash,actor_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
          [
            actor.organizationId,
            projectId,
            id,
            this.imageHash(projectId, row.comic_id, layer),
            actor.userId,
          ],
        );
        return { id, layerId, approved: true };
      },
    );
  }
}
