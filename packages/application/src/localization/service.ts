import { randomUUID } from 'node:crypto';
import {
  editionLocale,
  localizedTextHash,
  translationIssues,
  validateGlossary,
  type GlossaryTerm,
} from '@vega/domain';
import type { WorkScope } from '@vega/persistence';
import type { LocalizationSource, LocalizationTarget } from '@vega/persistence';
import { Works } from '../works/service.js';
import { IdentityError, type Actor } from '../identity/service.js';
export class Localization {
  constructor(readonly works: Works) {}
  candidates(actor: Actor, projectId: string) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.projects.load(c, actor, projectId, 'works.read');
      const branches = (
        await c.query(
          'SELECT b.work_id,b.id branch_id,b.head_revision_id,w.title FROM work_branches b JOIN works w ON w.id=b.work_id WHERE b.organization_id=$1 AND b.project_id=$2 ORDER BY b.id LIMIT 100',
          [actor.organizationId, projectId],
        )
      ).rows;
      const items = [];
      for (const b of branches) {
        const scope = {
          organizationId: actor.organizationId,
          projectId,
          workId: b.work_id,
          branchId: b.branch_id,
        };
        try {
          await this.works.authorize(c, actor, scope);
        } catch (e) {
          if (e instanceof IdentityError && [403, 404].includes(e.status)) continue;
          throw e;
        }
        const revision = await this.works.read(c, scope, b.head_revision_id);
        for (const node of revision.nodes
          .filter((n) => typeof n.text === 'string' && n.text.trim())
          .slice(0, 500)) {
          const old = (
            await c.query(
              'SELECT id FROM localization_sources WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 AND node_id=$5 ORDER BY created_at DESC LIMIT 1',
              [actor.organizationId, projectId, b.work_id, b.branch_id, node.id],
            )
          ).rows[0];
          items.push({
            workId: b.work_id,
            branchId: b.branch_id,
            nodeId: node.id,
            revisionId: b.head_revision_id as string,
            title: b.title,
            text: node.text,
            sourceId: old?.id ?? null,
          });
        }
      }
      return { items };
    });
  }
  approve(
    actor: Actor,
    projectId: string,
    sourceId: string,
    targetId: string,
    kind: 'text' | 'layout',
    hash: string,
    proofId?: string,
  ) {
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.works.projects.requireApprover(c, actor, projectId);
        const doc = await this.get(actor, projectId, sourceId),
          target = doc.targets.find((t) => t.id === targetId);
        if (!target || !['text', 'layout'].includes(kind))
          throw new IdentityError(404, 'TRANSLATION_NOT_FOUND');
        if (localizedTextHash(target.text) !== hash)
          throw new IdentityError(412, 'TRANSLATION_HASH_STALE');
        const glossary = await this.glossary(actor, projectId, target.locale);
        if (doc.stale || translationIssues(doc.source.text, target.text, glossary.terms).length)
          throw new IdentityError(409, 'TRANSLATION_APPROVAL_BLOCKED');
        if (
          kind === 'layout' &&
          !doc.approvals.some((a) => a.target_id === targetId && a.kind === 'text')
        )
          throw new IdentityError(409, 'TRANSLATION_TEXT_APPROVAL_REQUIRED');
        if (kind === 'layout') {
          const proof = (
            await c.query(
              'SELECT * FROM language_layout_proofs WHERE organization_id=$1 AND project_id=$2 AND id=$3 AND target_id=$4 AND text_hash=$5',
              [actor.organizationId, projectId, proofId ?? null, targetId, hash],
            )
          ).rows[0];
          if (!proof || proof.result.issues.length || !proof.artifact_hash)
            throw new IdentityError(409, 'TRANSLATION_LAYOUT_PROOF_REQUIRED');
        }
        await c.query(
          'INSERT INTO localization_approvals(organization_id,project_id,target_id,kind,canonical_hash,created_by,proof_id) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING',
          [
            actor.organizationId,
            projectId,
            targetId,
            kind,
            hash,
            actor.userId,
            kind === 'layout' ? proofId : null,
          ],
        );
        return { targetId, kind, approved: true };
      },
    );
  }
  source(actor: Actor, scope: WorkScope, nodeId: string, locale: string) {
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.works.projects.loadActive(c, actor, scope.projectId, 'works.write', true);
        await this.works.authorize(c, actor, scope, true);
        const head = (
          await c.query('SELECT head_revision_id FROM work_branches WHERE id=$1', [scope.branchId])
        ).rows[0].head_revision_id;
        const revision = await this.works.read(c, scope, head),
          node = revision.nodes.find((n) => n.id === nodeId);
        if (!node || typeof node.text !== 'string' || node.text.length > 100000)
          throw new IdentityError(422, 'LOCALIZATION_SOURCE_INVALID');
        const code = editionLocale(locale),
          prior = (
            await c.query<LocalizationSource>(
              'SELECT * FROM localization_sources WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 AND node_id=$5 ORDER BY created_at DESC LIMIT 1',
              [actor.organizationId, scope.projectId, scope.workId, scope.branchId, nodeId],
            )
          ).rows[0];
        if (prior && prior.revision_id === head) {
          if (prior.locale !== code)
            throw new IdentityError(409, 'LOCALIZATION_SOURCE_LOCALE_CONFLICT');
          return prior;
        }
        const row: LocalizationSource = {
          id: randomUUID(),
          organization_id: actor.organizationId,
          project_id: scope.projectId,
          work_id: scope.workId,
          branch_id: scope.branchId,
          node_id: nodeId,
          revision_id: head,
          segment_id: prior?.segment_id ?? randomUUID(),
          locale: code,
          source_hash: localizedTextHash(node.text),
          text: node.text,
        };
        await c.query(
          'INSERT INTO localization_sources(id,organization_id,project_id,work_id,branch_id,node_id,revision_id,segment_id,locale,source_hash,text,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
          [
            row.id,
            actor.organizationId,
            scope.projectId,
            scope.workId,
            scope.branchId,
            nodeId,
            head,
            row.segment_id,
            code,
            row.source_hash,
            row.text,
            actor.userId,
          ],
        );
        return row;
      },
    );
  }
  get(actor: Actor, projectId: string, id: string) {
    return this.works.projects.run(actor, async (c) => {
      const source = (
        await c.query<LocalizationSource>(
          'SELECT * FROM localization_sources WHERE organization_id=$1 AND project_id=$2 AND id=$3',
          [actor.organizationId, projectId, id],
        )
      ).rows[0];
      if (!source) throw new IdentityError(404, 'LOCALIZATION_SOURCE_NOT_FOUND');
      const scope = {
        organizationId: actor.organizationId,
        projectId,
        workId: source.work_id,
        branchId: source.branch_id,
      };
      await this.works.authorize(c, actor, scope);
      const head = (
        await c.query('SELECT head_revision_id FROM work_branches WHERE id=$1', [source.branch_id])
      ).rows[0].head_revision_id;
      const revision = await this.works.read(c, scope, head),
        current = revision.nodes.find((n) => n.id === source.node_id);
      const stale =
        typeof current?.text !== 'string' || localizedTextHash(current.text) !== source.source_hash;
      const targets = (
        await c.query<LocalizationTarget>(
          'SELECT * FROM localization_targets WHERE organization_id=$1 AND project_id=$2 AND source_id=$3 ORDER BY created_at,version',
          [actor.organizationId, projectId, id],
        )
      ).rows;
      const approvals = (
        await c.query(
          'SELECT a.* FROM localization_approvals a JOIN localization_targets t ON t.id=a.target_id WHERE a.organization_id=$1 AND a.project_id=$2 AND t.source_id=$3',
          [actor.organizationId, projectId, id],
        )
      ).rows;
      return {
        source,
        currentText: current?.text ?? null,
        stale,
        targets: targets.map((t) => ({ ...t, hash: localizedTextHash(t.text) })),
        approvals,
      };
    });
  }
  glossary(actor: Actor, projectId: string, locale: string) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.projects.load(c, actor, projectId, 'works.read');
      return (
        (
          await c.query<{ id: string; version: number; terms: GlossaryTerm[] }>(
            'SELECT id,version,terms FROM localization_glossaries WHERE organization_id=$1 AND project_id=$2 AND locale=$3 ORDER BY version DESC LIMIT 1',
            [actor.organizationId, projectId, editionLocale(locale)],
          )
        ).rows[0] ?? { id: null, version: 0, terms: [] }
      );
    });
  }
  saveGlossary(
    actor: Actor,
    projectId: string,
    locale: string,
    terms: GlossaryTerm[],
    expectedVersion: number,
  ) {
    validateGlossary(terms);
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.works.projects.loadActive(c, actor, projectId, 'works.write', true);
        const prior = await this.glossary(actor, projectId, locale);
        if (prior.version !== expectedVersion)
          throw new IdentityError(412, 'GLOSSARY_VERSION_CONFLICT');
        const id = randomUUID();
        await c.query(
          'INSERT INTO localization_glossaries(id,organization_id,project_id,locale,version,terms,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [
            id,
            actor.organizationId,
            projectId,
            editionLocale(locale),
            prior.version + 1,
            JSON.stringify(terms),
            actor.userId,
          ],
        );
        return { id, version: prior.version + 1, terms };
      },
    );
  }
  target(
    actor: Actor,
    projectId: string,
    sourceId: string,
    input: { locale: string; text: string; expectedVersion: number; state?: 'machine' | 'review' },
  ) {
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.works.projects.loadActive(c, actor, projectId, 'works.write', true);
        const { source } = await this.get(actor, projectId, sourceId);
        await this.works.authorize(
          c,
          actor,
          {
            organizationId: actor.organizationId,
            projectId,
            workId: source.work_id,
            branchId: source.branch_id,
          },
          true,
        );
        const locale = editionLocale(input.locale),
          glossary = await this.glossary(actor, projectId, locale),
          issues = translationIssues(source.text, input.text, glossary.terms);
        if (issues.includes('TARGET_TEXT_INVALID'))
          throw new IdentityError(422, 'TARGET_TEXT_INVALID');
        if (input.state && !['machine', 'review'].includes(input.state))
          throw new IdentityError(422, 'TARGET_STATE_INVALID');
        const version = Number(
          (
            await c.query(
              'SELECT coalesce(max(version),0) n FROM localization_targets WHERE organization_id=$1 AND project_id=$2 AND source_id=$3 AND locale=$4',
              [actor.organizationId, projectId, sourceId, locale],
            )
          ).rows[0].n,
        );
        if (version !== input.expectedVersion)
          throw new IdentityError(412, 'TRANSLATION_VERSION_CONFLICT');
        const row: LocalizationTarget = {
          id: randomUUID(),
          source_id: sourceId,
          locale,
          version: version + 1,
          text: input.text,
          state: input.state ?? 'review',
          issues,
        };
        await c.query(
          'INSERT INTO localization_targets(id,organization_id,project_id,source_id,locale,version,text,state,issues,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
          [
            row.id,
            actor.organizationId,
            projectId,
            sourceId,
            locale,
            row.version,
            row.text,
            row.state,
            JSON.stringify(issues),
            actor.userId,
          ],
        );
        return row;
      },
    );
  }
  memory(actor: Actor, projectId: string, sourceId: string, locale: string) {
    return this.works.projects.run(actor, async (c) => {
      const { source } = await this.get(actor, projectId, sourceId);
      const rows = (
        await c.query<LocalizationTarget & { work_id: string; branch_id: string }>(
          "SELECT t.*,s.work_id,s.branch_id FROM localization_targets t JOIN localization_sources s ON s.id=t.source_id JOIN localization_approvals a ON a.target_id=t.id AND a.kind='text' WHERE t.organization_id=$1 AND t.project_id=$2 AND t.locale=$3 AND s.source_hash=$4 ORDER BY t.created_at DESC LIMIT 50",
          [actor.organizationId, projectId, editionLocale(locale), source.source_hash],
        )
      ).rows;
      const permitted = [];
      for (const row of rows) {
        try {
          await this.works.authorize(c, actor, {
            organizationId: actor.organizationId,
            projectId,
            workId: row.work_id,
            branchId: row.branch_id,
          });
          permitted.push(row);
        } catch (e) {
          if (!(e instanceof IdentityError) || ![403, 404].includes(e.status)) throw e;
        }
      }
      return { items: permitted };
    });
  }
}
