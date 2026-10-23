import { randomUUID } from 'node:crypto';
import { validateLayout, canonicalJson, contentHash, type LayoutDocument } from '@vega/domain';
import { Rights } from '../rights/service.js';
import { Works } from '../works/service.js';
import { Adaptations } from '../adaptations/service.js';
import { Localization } from '../localization/service.js';
import { IdentityError, type Actor } from '../identity/service.js';
interface LayoutRow {
  id: string;
  document_id: string;
  version: number;
  document: LayoutDocument;
  canonical_hash: string;
}
export class Layouts {
  approveSpread(actor: Actor, projectId: string, id: string, spreadId: string, hash: string) {
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.requireApprover(c, actor, projectId);
        const row = await this.get(actor, projectId, id);
        if (row.canonical_hash !== hash) throw new IdentityError(412, 'LAYOUT_APPROVAL_HASH_STALE');
        if (!row.document.spreads.some((s) => s.id === spreadId && s.locked))
          throw new IdentityError(409, 'LAYOUT_LOCKED_SPREAD_REQUIRED');
        await c.query(
          'INSERT INTO layout_spread_approvals(organization_id,project_id,layout_revision_id,spread_id,canonical_hash,created_by) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',
          [actor.organizationId, projectId, id, spreadId, hash, actor.userId],
        );
        return { approved: true, id, spreadId };
      },
    );
  }
  readonly works: Works;
  constructor(readonly rights: Rights) {
    this.works = new Works(rights.uploads.projects.pool, rights.uploads.projects.identity);
  }
  get projects() {
    return this.works.projects;
  }
  async inspect(actor: Actor, projectId: string, d: LayoutDocument) {
    try {
      validateLayout(d);
    } catch (e) {
      throw new IdentityError(422, e instanceof Error ? e.message : 'LAYOUT_INVALID');
    }
    return this.projects.run(actor, async (c) => {
      const content: Record<
          string,
          { text: string; role: string; styleId: string; sourceHash: string }
        > = {},
        resources: Record<string, { assetVersionId: string; hash: string; mime: string }> = {};
      for (const story of d.stories)
        for (const block of story.blocks) {
          await new Adaptations(this.works).authorizeRef(c, actor, projectId, block.source);
          const revision = await this.works.read(
              c,
              { organizationId: actor.organizationId, ...block.source },
              block.source.revisionId,
            ),
            node = revision.nodes.find((n) => n.id === block.source.nodeId)!;
          let text = node.text ?? String(node.data.title ?? '');
          if (block.translationTargetId) {
            const row = (
              await c.query(
                'SELECT t.source_id FROM localization_targets t WHERE t.organization_id=$1 AND t.project_id=$2 AND t.id=$3',
                [actor.organizationId, projectId, block.translationTargetId],
              )
            ).rows[0];
            if (!row) throw new IdentityError(422, 'LAYOUT_TRANSLATION_REF_INVALID');
            const loc = await new Localization(this.works).get(actor, projectId, row.source_id),
              target = loc.targets.find((t) => t.id === block.translationTargetId)!;
            if (
              loc.source.work_id !== block.source.workId ||
              loc.source.node_id !== block.source.nodeId ||
              loc.source.revision_id !== block.source.revisionId ||
              target.locale !== d.locale
            )
              throw new IdentityError(422, 'LAYOUT_TRANSLATION_SOURCE_MISMATCH');
            text = target.text;
          }
          content[block.id] = {
            text,
            role: block.role,
            styleId: block.paragraphStyleId,
            sourceHash: revision.hash,
          };
        }
      for (const spread of d.spreads)
        for (const page of spread.pages)
          for (const frame of page.frames)
            if (frame.assetVersionId) {
              const asset = await this.rights.version(c, actor, frame.assetVersionId);
              if (asset.project_id !== projectId)
                throw new IdentityError(422, 'LAYOUT_RESOURCE_SCOPE_INVALID');
              const upload = await this.rights.uploads.load(c, actor, asset.upload_id);
              if (upload.state !== 'clean' || upload.mime !== 'image/png')
                throw new IdentityError(409, 'LAYOUT_CLEAN_PNG_REQUIRED');
              resources[frame.assetVersionId] = {
                assetVersionId: frame.assetVersionId,
                hash: upload.expected_hash,
                mime: upload.mime,
              };
            }
      return { content, resources };
    });
  }
  save(
    actor: Actor,
    projectId: string,
    input: {
      document: LayoutDocument;
      documentId?: string;
      expectedVersion: number;
      lockToken?: string;
    },
    unlock = false,
  ) {
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.loadActive(c, actor, projectId, 'works.write', true);
        await this.inspect(actor, projectId, input.document);
        const documentId = input.documentId ?? randomUUID(),
          prior = (
            await c.query<LayoutRow>(
              'SELECT * FROM layout_versions WHERE organization_id=$1 AND project_id=$2 AND document_id=$3 ORDER BY version DESC LIMIT 1',
              [actor.organizationId, projectId, documentId],
            )
          ).rows[0];
        if ((prior?.version ?? 0) !== input.expectedVersion || (input.documentId && !prior))
          throw new IdentityError(412, 'LAYOUT_VERSION_CONFLICT');
        if (
          prior &&
          !(
            await c.query(
              'SELECT 1 FROM layout_locks WHERE organization_id=$1 AND project_id=$2 AND document_id=$3 AND owner_id=$4 AND token=$5 AND expires_at>clock_timestamp() FOR UPDATE',
              [actor.organizationId, projectId, documentId, actor.userId, input.lockToken ?? null],
            )
          ).rowCount
        )
          throw new IdentityError(423, 'LAYOUT_LOCK_REQUIRED');
        if (prior && !unlock) {
          for (const spread of prior.document.spreads.filter((s) => s.locked))
            if (
              canonicalJson(spread) !==
              canonicalJson(input.document.spreads.find((s) => s.id === spread.id) ?? null)
            )
              throw new IdentityError(423, 'LAYOUT_SPREAD_LOCKED');
          if (prior.document.spreads.some((s) => s.locked))
            for (const key of ['styles', 'stories', 'size', 'masters', 'locale'] as const)
              if (canonicalJson(prior.document[key]) !== canonicalJson(input.document[key]))
                throw new IdentityError(423, 'LAYOUT_LOCKED_DEPENDENCY');
        }
        const bytes = canonicalJson(input.document);
        if (Buffer.byteLength(bytes) > 4000000) throw new IdentityError(422, 'LAYOUT_SIZE_LIMIT');
        const id = randomUUID(),
          hash = contentHash(bytes),
          version = (prior?.version ?? 0) + 1;
        await c.query(
          'INSERT INTO layout_versions(id,organization_id,project_id,document_id,version,document,canonical_hash,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
          [id, actor.organizationId, projectId, documentId, version, bytes, hash, actor.userId],
        );
        return { id, documentId, version, hash };
      },
    );
  }
  get(actor: Actor, projectId: string, id: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      const row = (
        await c.query<LayoutRow>(
          'SELECT * FROM layout_versions WHERE organization_id=$1 AND project_id=$2 AND id=$3',
          [actor.organizationId, projectId, id],
        )
      ).rows[0];
      if (!row) throw new IdentityError(404, 'LAYOUT_NOT_FOUND');
      return { ...row, ...(await this.inspect(actor, projectId, row.document)) };
    });
  }
  list(actor: Actor, projectId: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      const rows = (
          await c.query<LayoutRow>(
            'SELECT * FROM layout_versions WHERE organization_id=$1 AND project_id=$2 ORDER BY created_at DESC LIMIT 100',
            [actor.organizationId, projectId],
          )
        ).rows,
        items = [];
      for (const row of rows) {
        try {
          await this.inspect(actor, projectId, row.document);
          items.push({
            id: row.id,
            documentId: row.document_id,
            version: row.version,
            title: row.document.title,
          });
        } catch (e) {
          if (e instanceof IdentityError && [403, 404].includes(e.status)) continue;
          throw e;
        }
      }
      return { items };
    });
  }
  async spreadLock(
    actor: Actor,
    projectId: string,
    id: string,
    spreadId: string,
    locked: boolean,
    lockToken?: string,
  ) {
    const row = await this.get(actor, projectId, id),
      document = structuredClone(row.document),
      spread = document.spreads.find((s) => s.id === spreadId);
    if (!spread) throw new IdentityError(404, 'LAYOUT_SPREAD_NOT_FOUND');
    spread.locked = locked;
    return this.save(
      actor,
      projectId,
      {
        document,
        documentId: row.document_id,
        expectedVersion: row.version,
        ...(lockToken ? { lockToken } : {}),
      },
      true,
    );
  }
  lock(
    actor: Actor,
    projectId: string,
    id: string,
    action: 'acquire' | 'renew' | 'release',
    token?: string,
  ) {
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.loadActive(c, actor, projectId, 'works.write', true);
        const row = await this.get(actor, projectId, id);
        if (!['acquire', 'renew', 'release'].includes(action))
          throw new IdentityError(422, 'LAYOUT_LOCK_ACTION');
        const lock = (
            await c.query(
              'SELECT *,expires_at>clock_timestamp() active FROM layout_locks WHERE organization_id=$1 AND project_id=$2 AND document_id=$3 FOR UPDATE',
              [actor.organizationId, projectId, row.document_id],
            )
          ).rows[0],
          owner = lock?.owner_id === actor.userId && lock?.token === token;
        if (lock?.active && !owner) throw new IdentityError(423, 'LAYOUT_LOCK_HELD');
        if (action === 'release') {
          await c.query(
            'DELETE FROM layout_locks WHERE organization_id=$1 AND project_id=$2 AND document_id=$3',
            [actor.organizationId, projectId, row.document_id],
          );
          return { token: '', released: true };
        }
        if (action === 'renew' && (!owner || !lock?.active))
          throw new IdentityError(423, 'LAYOUT_LOCK_EXPIRED');
        const next = action === 'renew' ? token! : randomUUID();
        await c.query(
          "INSERT INTO layout_locks(organization_id,project_id,document_id,owner_id,token,expires_at) VALUES($1,$2,$3,$4,$5,clock_timestamp()+interval '45 seconds') ON CONFLICT(organization_id,project_id,document_id) DO UPDATE SET owner_id=excluded.owner_id,token=excluded.token,expires_at=excluded.expires_at",
          [actor.organizationId, projectId, row.document_id, actor.userId, next],
        );
        return { token: next, released: false };
      },
    );
  }
}
