import { randomUUID } from 'node:crypto';
import {
  validateTimeline,
  frameSeconds,
  canonicalJson,
  contentHash,
  type MediaTimeline,
} from '@vega/domain';
import { MediaSources } from './sources.js';
import { Storyboards } from '../storyboard/service.js';
import { IdentityError, type Actor } from '../identity/service.js';
export class MediaTimelines {
  constructor(readonly sources: MediaSources) {}
  get projects() {
    return this.sources.projects;
  }
  async inspect(actor: Actor, projectId: string, d: MediaTimeline) {
    try {
      validateTimeline(d);
    } catch (e) {
      throw new IdentityError(422, e instanceof Error ? e.message : 'MEDIA_TIMELINE_INVALID');
    }
    const board = d.storyboardRevisionId
      ? await new Storyboards(this.sources.rights).get(actor, projectId, d.storyboardRevisionId)
      : null;
    for (const t of d.tracks)
      for (const clip of t.clips) {
        if (clip.shotPanelId && !board?.document.panels.some((p) => p.id === clip.shotPanelId))
          throw new IdentityError(422, 'MEDIA_SHOT_REF_INVALID');
        if (clip.sourceId) {
          const s = await this.sources.get(actor, projectId, clip.sourceId);
          const video = s.metadata.streams.some((s) => s.codec_type === 'video');
          if (
            video !== (t.kind === 'shots') ||
            frameSeconds(clip.trimFrame + clip.durationFrames, d.fps) >
              s.metadata.durationSeconds + 0.001
          )
            throw new IdentityError(422, 'MEDIA_CLIP_SOURCE_RANGE');
        } else {
          const m = await this.sources.master(actor, projectId, clip.imageVersionId!);
          if (m.mime !== 'image/png' || clip.trimFrame !== 0)
            throw new IdentityError(422, 'MEDIA_IMAGE_INVALID');
        }
      }
    return { storyboardStale: board?.stale ?? [] };
  }
  save(
    actor: Actor,
    projectId: string,
    input: {
      document: MediaTimeline;
      documentId?: string;
      expectedVersion: number;
      lockToken?: string;
    },
  ) {
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.loadActive(c, actor, projectId, 'works.write', true);
        await this.inspect(actor, projectId, input.document);
        const documentId = input.documentId ?? randomUUID(),
          n = Number(
            (
              await c.query(
                'SELECT coalesce(max(version),0) n FROM media_timelines WHERE organization_id=$1 AND project_id=$2 AND document_id=$3',
                [actor.organizationId, projectId, documentId],
              )
            ).rows[0].n,
          );
        if (n !== input.expectedVersion || (input.documentId && !n))
          throw new IdentityError(412, 'MEDIA_VERSION_CONFLICT');
        if (n) {
          const lock = (
            await c.query(
              'SELECT 1 FROM media_locks WHERE organization_id=$1 AND project_id=$2 AND document_id=$3 AND owner_id=$4 AND token=$5 AND expires_at>clock_timestamp() FOR UPDATE',
              [actor.organizationId, projectId, documentId, actor.userId, input.lockToken ?? null],
            )
          ).rowCount;
          if (!lock) throw new IdentityError(423, 'MEDIA_LOCK_REQUIRED');
        }
        const id = randomUUID(),
          hash = contentHash(canonicalJson(input.document));
        await c.query(
          'INSERT INTO media_timelines(id,organization_id,project_id,document_id,version,document,canonical_hash,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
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
          document: MediaTimeline;
          canonical_hash: string;
        }>('SELECT * FROM media_timelines WHERE organization_id=$1 AND project_id=$2 AND id=$3', [
          actor.organizationId,
          projectId,
          id,
        ])
      ).rows[0];
      if (!row) throw new IdentityError(404, 'MEDIA_TIMELINE_NOT_FOUND');
      return { ...row, ...(await this.inspect(actor, projectId, row.document)) };
    });
  }
  list(actor: Actor, projectId: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      const rows = (
          await c.query<{ id: string }>(
            'SELECT id FROM media_timelines WHERE organization_id=$1 AND project_id=$2 ORDER BY created_at DESC LIMIT 100',
            [actor.organizationId, projectId],
          )
        ).rows,
        items = [];
      for (const r of rows) {
        try {
          const row = await this.get(actor, projectId, r.id);
          items.push({ id: row.id, title: row.document.title, version: row.version });
        } catch (e) {
          if (e instanceof IdentityError && e.status === 403) continue;
          throw e;
        }
      }
      return { items };
    });
  }
  lock(
    actor: Actor,
    projectId: string,
    id: string,
    input: { action: 'acquire' | 'renew' | 'release' | 'override'; token?: string },
  ) {
    return this.projects.run(actor, async (c) => {
      await this.projects.loadActive(c, actor, projectId, 'works.write', true);
      const row = await this.get(actor, projectId, id);
      if (!['acquire', 'renew', 'release', 'override'].includes(input.action))
        throw new IdentityError(422, 'MEDIA_LOCK_ACTION');
      if (input.action === 'override') await this.projects.identity.requireAdministrator(actor);
      const lock = (
        await c.query<{ owner_id: string; token: string; active: boolean }>(
          'SELECT *,expires_at>clock_timestamp() active FROM media_locks WHERE organization_id=$1 AND project_id=$2 AND document_id=$3 FOR UPDATE',
          [actor.organizationId, projectId, row.document_id],
        )
      ).rows[0];
      const owner = lock?.owner_id === actor.userId && lock?.token === input.token;
      if (input.action === 'release') {
        if (lock && !owner) throw new IdentityError(423, 'MEDIA_LOCK_HELD');
        await c.query(
          'DELETE FROM media_locks WHERE organization_id=$1 AND project_id=$2 AND document_id=$3',
          [actor.organizationId, projectId, row.document_id],
        );
        return { released: true };
      }
      if (input.action === 'renew' && (!owner || !lock?.active))
        throw new IdentityError(423, 'MEDIA_LOCK_EXPIRED');
      if (lock?.active && !owner && input.action !== 'override')
        throw new IdentityError(423, 'MEDIA_LOCK_HELD');
      const token = input.action === 'renew' ? input.token! : randomUUID();
      const r = (
        await c.query(
          "INSERT INTO media_locks(organization_id,project_id,document_id,owner_id,token,expires_at) VALUES($1,$2,$3,$4,$5,clock_timestamp()+interval '30 seconds') ON CONFLICT(organization_id,project_id,document_id) DO UPDATE SET owner_id=excluded.owner_id,token=excluded.token,expires_at=excluded.expires_at RETURNING token,expires_at",
          [actor.organizationId, projectId, row.document_id, actor.userId, token],
        )
      ).rows[0];
      return r;
    });
  }
}
