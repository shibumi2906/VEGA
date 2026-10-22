import { randomUUID } from 'node:crypto';
import {
  coloringPreflight,
  validateColoring,
  canonicalJson,
  contentHash,
  coloringSvg,
  type ColoringDocument,
} from '@vega/domain';
import { Rights } from '../rights/service.js';
import { IdentityError, type Actor } from '../identity/service.js';
interface ColoringRow {
  id: string;
  document_id: string;
  version: number;
  document: ColoringDocument;
  canonical_hash: string;
}
export class Coloring {
  constructor(readonly rights: Rights) {}
  get projects() {
    return this.rights.uploads.projects;
  }
  async validate(actor: Actor, projectId: string, document: ColoringDocument) {
    try {
      validateColoring(document);
    } catch {
      throw new IdentityError(422, 'COLORING_DOCUMENT_INVALID');
    }
    await this.projects.run(actor, async (c) => {
      for (const o of document.overlays) {
        const asset = await this.rights.version(c, actor, o.assetVersionId);
        if (asset.project_id !== projectId)
          throw new IdentityError(422, 'COLORING_RESOURCE_SCOPE_INVALID');
        const upload = await this.rights.uploads.load(c, actor, asset.upload_id);
        if (upload.state !== 'clean' || upload.mime !== 'image/png')
          throw new IdentityError(409, 'COLORING_CLEAN_PNG_REQUIRED');
      }
    });
  }
  save(
    actor: Actor,
    projectId: string,
    input: { document: ColoringDocument; documentId?: string; expectedVersion: number },
  ) {
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.loadActive(c, actor, projectId, 'works.write', true);
        await this.validate(actor, projectId, input.document);
        const documentId = input.documentId ?? randomUUID(),
          previous = Number(
            (
              await c.query(
                'SELECT coalesce(max(version),0) n FROM coloring_documents WHERE organization_id=$1 AND project_id=$2 AND document_id=$3',
                [actor.organizationId, projectId, documentId],
              )
            ).rows[0].n,
          );
        if (previous !== input.expectedVersion)
          throw new IdentityError(412, 'COLORING_VERSION_CONFLICT');
        if (input.documentId && !previous) throw new IdentityError(404, 'COLORING_NOT_FOUND');
        const bytes = canonicalJson(input.document);
        if (bytes.length > 4000000) throw new IdentityError(422, 'COLORING_SIZE_LIMIT');
        const id = randomUUID(),
          hash = contentHash(bytes);
        await c.query(
          'INSERT INTO coloring_documents(id,organization_id,project_id,document_id,version,document,canonical_hash,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
          [
            id,
            actor.organizationId,
            projectId,
            documentId,
            previous + 1,
            JSON.stringify(input.document),
            hash,
            actor.userId,
          ],
        );
        return { id, documentId, version: previous + 1, hash };
      },
    );
  }
  get(actor: Actor, projectId: string, id: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      const row = (
        await c.query<ColoringRow>(
          'SELECT * FROM coloring_documents WHERE organization_id=$1 AND project_id=$2 AND id=$3',
          [actor.organizationId, projectId, id],
        )
      ).rows[0];
      if (!row) throw new IdentityError(404, 'COLORING_NOT_FOUND');
      await this.validate(actor, projectId, row.document);
      return {
        ...row,
        issues: coloringPreflight(row.document),
        canEdit: await this.projects.access.check(this.projects.principal(actor), 'works.write', {
          organizationId: actor.organizationId,
          projectId,
        }),
      };
    });
  }
  list(actor: Actor, projectId: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      return {
        items: (
          await c.query(
            "SELECT id,document_id,version,document->>'title' title FROM coloring_documents WHERE organization_id=$1 AND project_id=$2 ORDER BY created_at DESC LIMIT 100",
            [actor.organizationId, projectId],
          )
        ).rows,
      };
    });
  }
  async svg(actor: Actor, projectId: string, id: string) {
    const row = await this.get(actor, projectId, id);
    await this.projects.run(actor, (c) => this.projects.load(c, actor, projectId, 'works.export'));
    if (row.document.overlays.length) throw new IdentityError(409, 'USE_RIGHTS_CHECKED_EXPORT');
    return { svg: coloringSvg(row.document), hash: row.canonical_hash };
  }
}
