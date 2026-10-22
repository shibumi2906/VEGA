import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  contentHash,
  validateStoryboard,
  storyboardRows,
  type StoryboardDocument,
  type DirectorDocument,
} from '@vega/domain';
import { Rights } from '../rights/service.js';
import { Adaptations } from '../adaptations/service.js';
import { Works } from '../works/service.js';
import { IdentityError, type Actor } from '../identity/service.js';
export class Storyboards {
  constructor(readonly rights: Rights) {}
  get projects() {
    return this.rights.uploads.projects;
  }
  async inspect(actor: Actor, projectId: string, d: StoryboardDocument) {
    try {
      validateStoryboard(d);
    } catch (e) {
      throw new IdentityError(422, e instanceof Error ? e.message : 'STORYBOARD_INVALID');
    }
    return this.projects.run(actor, async (c) => {
      const stale: string[] = [],
        coverage: Record<string, { sceneId: string; covered: boolean }[]> = {};
      const images: Record<string, string> = {};
      for (const p of d.panels) {
        await new Adaptations(new Works(this.projects.pool, this.projects.identity)).authorizeRef(
          c,
          actor,
          projectId,
          p.source,
        );
        const source = (
          await c.query<{ document: DirectorDocument }>(
            'SELECT document FROM director_documents WHERE organization_id=$1 AND project_id=$2 AND id=$3',
            [actor.organizationId, projectId, p.source.revisionId],
          )
        ).rows[0]!.document;
        if (!source.scenes.some((s) => s.shots.some((shot) => shot.id === p.source.fragmentId)))
          throw new IdentityError(422, 'STORYBOARD_SHOT_REQUIRED');
        const head = (
          await c.query(
            'SELECT document_id FROM director_heads WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4',
            [actor.organizationId, projectId, p.source.workId, p.source.branchId],
          )
        ).rows[0];
        if (head?.document_id !== p.source.revisionId) stale.push(p.id);
        coverage[p.source.revisionId] = source.scenes.map((s) => ({
          sceneId: s.id,
          covered: d.panels.some(
            (panel) =>
              panel.source.revisionId === p.source.revisionId &&
              s.shots.some((shot) => shot.id === panel.source.fragmentId),
          ),
        }));
        if (p.imageVersionId) {
          const a = await this.rights.version(c, actor, p.imageVersionId);
          if (a.project_id !== projectId) throw new IdentityError(422, 'STORYBOARD_IMAGE_SCOPE');
          const u = await this.rights.uploads.load(c, actor, a.upload_id);
          if (u.state !== 'clean' || u.mime !== 'image/png')
            throw new IdentityError(409, 'STORYBOARD_CLEAN_PNG_REQUIRED');
          images[p.imageVersionId] = a.upload_id;
        }
      }
      return { stale, coverage, rows: storyboardRows(d), images };
    });
  }
  save(
    actor: Actor,
    projectId: string,
    input: { document: StoryboardDocument; documentId?: string; expectedVersion: number },
  ) {
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.loadActive(c, actor, projectId, 'works.write', true);
        await this.inspect(actor, projectId, input.document);
        if (Buffer.byteLength(JSON.stringify(input.document)) > 4000000)
          throw new IdentityError(422, 'STORYBOARD_SIZE_LIMIT');
        const documentId = input.documentId ?? randomUUID();
        const n = Number(
          (
            await c.query(
              'SELECT coalesce(max(version),0) n FROM storyboard_documents WHERE organization_id=$1 AND project_id=$2 AND document_id=$3',
              [actor.organizationId, projectId, documentId],
            )
          ).rows[0].n,
        );
        if (n !== input.expectedVersion || (input.documentId && !n))
          throw new IdentityError(412, 'STORYBOARD_VERSION_CONFLICT');
        const id = randomUUID(),
          hash = contentHash(canonicalJson(input.document));
        await c.query(
          'INSERT INTO storyboard_documents(id,organization_id,project_id,document_id,version,document,canonical_hash,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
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
          document: StoryboardDocument;
          canonical_hash: string;
        }>(
          'SELECT * FROM storyboard_documents WHERE organization_id=$1 AND project_id=$2 AND id=$3',
          [actor.organizationId, projectId, id],
        )
      ).rows[0];
      if (!row) throw new IdentityError(404, 'STORYBOARD_NOT_FOUND');
      return { ...row, ...(await this.inspect(actor, projectId, row.document)) };
    });
  }
  list(actor: Actor, projectId: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      const rows = (
        await c.query<{ id: string }>(
          'SELECT id FROM storyboard_documents WHERE organization_id=$1 AND project_id=$2 ORDER BY created_at DESC LIMIT 100',
          [actor.organizationId, projectId],
        )
      ).rows;
      const items = [];
      for (const r of rows) {
        try {
          const row = await this.get(actor, projectId, r.id);
          items.push({ id: r.id, title: row.document.title, version: row.version });
        } catch (e) {
          if (e instanceof IdentityError && e.status === 403) continue;
          throw e;
        }
      }
      return { items };
    });
  }
}
