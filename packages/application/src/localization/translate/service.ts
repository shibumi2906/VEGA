import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  contentHash,
  editionLocale,
  editionLocales,
  translationIssues,
  type GlossaryTerm,
  type ModelRoute,
} from '@vega/domain';
import { Localization } from '../service.js';
import { AiService } from '../../ai/service.js';
import { buildContext } from '../../ai/context/manifest.js';
import type { Actor } from '../../identity/service.js';
import { IdentityError } from '../../identity/service.js';
import type { Lease } from '../../operations/jobs/service.js';
export interface TranslationInput {
  source: string;
  locale: string;
  context: string;
  gender: string;
  character: string;
  terms: GlossaryTerm[];
}
export interface TranslationProvider {
  translate(input: TranslationInput): Promise<{ text: string; machine: true }>;
}
export class FakeTranslationProvider implements TranslationProvider {
  async translate(input: TranslationInput): Promise<{ text: string; machine: true }> {
    let text = input.source;
    for (const term of input.terms) text = text.replaceAll(term.source, term.target);
    return { text: `[Local Fake ${input.locale}] ${text}`, machine: true };
  }
}
export class TranslationJobs {
  constructor(
    readonly localization: Localization,
    readonly ai: AiService,
    readonly provider: TranslationProvider = new FakeTranslationProvider(),
  ) {}
  async batch(
    actor: Actor,
    projectId: string,
    sourceId: string,
    key: string,
    quotes: Record<string, string>,
    hints: { context: string; gender: string; character: string },
  ) {
    if (
      typeof key !== 'string' ||
      !key.trim() ||
      key.length > 100 ||
      Object.values(hints).some((v) => typeof v !== 'string' || v.length > 2000)
    )
      throw new IdentityError(422, 'TRANSLATION_BATCH_INVALID');
    const items = [];
    for (const locale of editionLocales)
      items.push(
        await this.enqueue(actor, projectId, sourceId, key, locale, quotes[locale]!, hints),
      );
    return { items, fake: true };
  }
  enqueue(
    actor: Actor,
    projectId: string,
    sourceId: string,
    key: string,
    localeInput: string,
    quoteId: string,
    hints: { context: string; gender: string; character: string },
  ) {
    return this.ai.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.ai.works.projects.loadActive(c, actor, projectId, 'works.write', true);
        await this.ai.works.projects.load(c, actor, projectId, 'ai.run');
        const locale = editionLocale(localeInput),
          doc = await this.localization.get(actor, projectId, sourceId);
        if (doc.stale) throw new IdentityError(409, 'TRANSLATION_SOURCE_STALE');
        const hash = contentHash(canonicalJson({ sourceId, locale, hints }));
        const existing = (
          await c.query(
            'SELECT job_id,request_hash FROM localization_jobs WHERE organization_id=$1 AND project_id=$2 AND batch_key=$3 AND locale=$4',
            [actor.organizationId, projectId, key, locale],
          )
        ).rows[0];
        if (existing) {
          if (existing.request_hash !== hash)
            throw new IdentityError(409, 'TRANSLATION_KEY_REUSED');
          return { id: existing.job_id, locale, reused: true };
        }
        const reservation = await this.ai.budget.reserveIn(c, actor, projectId, quoteId),
          route = reservation.quote.route as ModelRoute;
        if (route.capability !== 'localization.translate' || reservation.quote.chunks !== 1)
          throw new IdentityError(422, 'TRANSLATION_QUOTE_INVALID');
        const terms = await this.localization.glossary(actor, projectId, locale),
          input: TranslationInput = {
            source: doc.source.text,
            locale,
            ...hints,
            terms: terms.terms,
          };
        const context = buildContext(
          [
            {
              id: sourceId,
              kind: 'revision',
              version: doc.source.revision_id,
              hash: doc.source.source_hash,
              text: doc.source.text,
              dataClass: 'internal',
              state: 'active',
            },
            {
              id: terms.id ?? 'empty-glossary',
              kind: 'plan',
              version: String(terms.version),
              hash: contentHash(canonicalJson(input)),
              text: canonicalJson(input),
              dataClass: 'internal',
              state: 'active',
            },
          ],
          route,
          await this.ai.policy(c, actor),
        );
        const request = { input, context, route, sourceHash: doc.source.source_hash },
          id = randomUUID();
        await c.query(
          "INSERT INTO jobs(id,organization_id,project_id,created_by,kind,input,input_hash,max_attempts) VALUES($1,$2,$3,$4,'localization.translate',$5,$6,2)",
          [
            id,
            actor.organizationId,
            projectId,
            actor.userId,
            JSON.stringify({ items: [locale] }),
            hash,
          ],
        );
        await c.query(
          'INSERT INTO localization_jobs(job_id,organization_id,project_id,source_id,locale,batch_key,request_hash,reservation_id,request) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [
            id,
            actor.organizationId,
            projectId,
            sourceId,
            locale,
            key,
            hash,
            reservation.id,
            JSON.stringify(request),
          ],
        );
        return { id, locale, reused: false };
      },
    );
  }
  async execute(actor: Actor, lease: Lease) {
    const task = await this.ai.works.projects.run(actor, async (c) => {
      await this.ai.jobs.fenced(c, actor, lease);
      const row = (
        await c.query('SELECT * FROM localization_jobs WHERE organization_id=$1 AND job_id=$2', [
          actor.organizationId,
          lease.id,
        ])
      ).rows[0];
      if (!row) throw new IdentityError(404, 'TRANSLATION_JOB_NOT_FOUND');
      const doc = await this.localization.get(actor, row.project_id, row.source_id);
      buildContext(
        [
          {
            id: doc.source.id,
            kind: 'revision',
            version: doc.source.revision_id,
            hash: doc.source.source_hash,
            text: doc.source.text,
            dataClass: 'internal',
            state: 'active',
          },
        ],
        row.request.route,
        await this.ai.policy(c, actor),
      );
      return row;
    });
    const output = await this.provider.translate(task.request.input as TranslationInput);
    if (
      !output ||
      output.machine !== true ||
      Object.keys(output).sort().join(',') !== 'machine,text' ||
      translationIssues(task.request.input.source, output.text, task.request.input.terms).length
    )
      throw new IdentityError(422, 'TRANSLATION_OUTPUT_INVALID');
    return this.ai.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.ai.jobs.fenced(c, actor, lease);
        const doc = await this.localization.get(actor, task.project_id, task.source_id);
        const version = Math.max(
          0,
          ...doc.targets.filter((t) => t.locale === task.locale).map((t) => t.version),
        );
        const target = await this.localization.target(actor, task.project_id, task.source_id, {
          locale: task.locale,
          text: output.text,
          expectedVersion: version,
          state: 'machine',
        });
        await c.query('UPDATE localization_jobs SET target_id=$2 WHERE job_id=$1', [
          lease.id,
          target.id,
        ]);
        await this.ai.budget.finishIn(c, actor, task.reservation_id, 'settle', '0', lease.id);
        await c.query("UPDATE jobs SET state='validating' WHERE id=$1", [lease.id]);
        await c.query(
          "UPDATE jobs SET state='completed',result=$2,lease_until=NULL,version=version+1 WHERE id=$1",
          [
            lease.id,
            JSON.stringify({
              targetId: target.id,
              locale: task.locale,
              fake: true,
              state: 'machine',
            }),
          ],
        );
        return target;
      },
    );
  }
}
