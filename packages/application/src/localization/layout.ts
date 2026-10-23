import { randomUUID, createHash } from 'node:crypto';
import { LanguageRenderer } from '@vega/platform';
import { canonicalJson, contentHash, localizedTextHash } from '@vega/domain';
import { Localization } from './service.js';
import { IdentityError, type Actor } from '../identity/service.js';
export class LanguageLayouts {
  constructor(
    readonly localization: Localization,
    readonly renderer = new LanguageRenderer(),
  ) {}
  async check(
    actor: Actor,
    projectId: string,
    sourceId: string,
    targetId: string,
    profile: { widthMm: number; heightMm: number; fontSizePt: number },
  ) {
    const doc = await this.localization.get(actor, projectId, sourceId),
      target = doc.targets.find((t) => t.id === targetId);
    if (!target) throw new IdentityError(404, 'TRANSLATION_NOT_FOUND');
    await this.localization.works.projects.run(actor, async (c) => {
      await this.localization.works.projects.loadActive(c, actor, projectId, 'works.write');
      await this.localization.works.authorize(
        c,
        actor,
        {
          organizationId: actor.organizationId,
          projectId,
          workId: doc.source.work_id,
          branchId: doc.source.branch_id,
        },
        true,
      );
    });
    let output;
    try {
      output = await this.renderer.render({ ...profile, locale: target.locale, text: target.text });
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('LANGUAGE_FRAME_'))
        throw new IdentityError(422, error.message);
      throw error;
    }
    return this.localization.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.localization.get(actor, projectId, sourceId);
        await this.localization.works.projects.loadActive(c, actor, projectId, 'works.write', true);
        await this.localization.works.authorize(
          c,
          actor,
          {
            organizationId: actor.organizationId,
            projectId,
            workId: doc.source.work_id,
            branchId: doc.source.branch_id,
          },
          true,
        );
        const id = randomUUID(),
          { pdf, html, ...result } = output;
        await c.query(
          'INSERT INTO language_layout_proofs(id,organization_id,project_id,target_id,text_hash,profile,profile_hash,result,pdf,artifact_hash,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
          [
            id,
            actor.organizationId,
            projectId,
            targetId,
            localizedTextHash(target.text),
            JSON.stringify(profile),
            contentHash(canonicalJson(profile)),
            JSON.stringify({ ...result, htmlHash: contentHash(html) }),
            pdf,
            pdf ? createHash('sha256').update(pdf).digest('hex') : null,
            actor.userId,
          ],
        );
        return { id, profile, ...result, ready: !result.issues.length };
      },
    );
  }
  get(actor: Actor, projectId: string, sourceId: string, id: string) {
    return this.localization.works.projects.run(actor, async (c) => {
      const doc = await this.localization.get(actor, projectId, sourceId);
      await this.localization.works.projects.load(c, actor, projectId, 'works.export');
      await this.localization.works.projects.access.require(
        c,
        this.localization.works.projects.principal(actor),
        'works.export',
        {
          organizationId: actor.organizationId,
          projectId,
          workId: doc.source.work_id,
        },
      );
      const row = (
        await c.query(
          'SELECT * FROM language_layout_proofs WHERE organization_id=$1 AND project_id=$2 AND id=$3',
          [actor.organizationId, projectId, id],
        )
      ).rows[0];
      if (!row || !doc.targets.some((t) => t.id === row.target_id))
        throw new IdentityError(404, 'LANGUAGE_PROOF_NOT_FOUND');
      return {
        id,
        pdf: row.pdf?.toString('base64') ?? null,
        result: row.result,
        profile: row.profile,
        hash: row.artifact_hash,
      };
    });
  }
}
