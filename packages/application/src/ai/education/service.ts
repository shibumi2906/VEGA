import { randomUUID } from 'node:crypto';
import { canonicalJson, contentHash, type ModelRoute, type TeacherKey } from '@vega/domain';
import { AiService } from '../service.js';
import { buildContext, type ContextSource } from '../context/manifest.js';
import { Adaptations } from '../../adaptations/service.js';
import { Education } from '../../education/service.js';
import { validateEducationPackage } from '../../education/validation/package.js';
import { IdentityError, type Actor } from '../../identity/service.js';
import type { Lease } from '../../operations/jobs/service.js';
interface Request {
  learnerRevisionId: string;
  sourceHash: string;
  contextHash: string;
  route: ModelRoute;
}
interface Generation {
  job_id: string;
  project_id: string;
  audience: 'learner' | 'teacher';
  reservation_id: string;
  request: Request;
  result_id: string | null;
  issues: unknown[];
}
export class EducationGeneration {
  constructor(
    readonly education: Education,
    readonly ai: AiService,
  ) {}
  async context(actor: Actor, projectId: string, id: string, route: ModelRoute) {
    const row = await this.education.get(actor, projectId, id);
    if (!['en', 'ru'].includes(row.document.language.split('-')[0]!))
      throw new IdentityError(422, 'EDUCATION_FAKE_LANGUAGE_UNSUPPORTED');
    return this.education.projects.run(actor, async (c) => {
      const sources: ContextSource[] = [
        {
          id: row.id,
          kind: 'plan' as const,
          version: row.id,
          hash: row.hash,
          text: canonicalJson(row.document),
          dataClass: 'internal' as const,
          state: 'active' as const,
        },
      ];
      for (const t of row.document.tasks) {
        if (!t.sources.length) throw new IdentityError(409, 'EDUCATION_EXACT_SOURCES_REQUIRED');
        for (const ref of t.sources) {
          await new Adaptations(this.ai.works).authorizeRef(c, actor, projectId, ref);
          if (ref.kind !== 'revision')
            throw new IdentityError(422, 'EDUCATION_REVISION_SOURCE_REQUIRED');
          const source = await this.ai.works.read(
            c,
            { organizationId: actor.organizationId, ...ref },
            ref.revisionId,
          );
          if (sources.some((s) => s.id === ref.revisionId + ':' + ref.nodeId)) continue;
          sources.push({
            id: ref.revisionId + ':' + ref.nodeId,
            kind: 'revision',
            version: ref.revisionId,
            hash: source.hash,
            text: canonicalJson(source.nodes),
            dataClass: 'internal' as const,
            state: 'active',
          });
        }
      }
      const context = buildContext(sources, route, await this.ai.policy(c, actor));
      return { row, context };
    });
  }
  create(
    actor: Actor,
    projectId: string,
    input: { learnerRevisionId: string; quoteId: string; audience: 'learner' | 'teacher' },
  ) {
    if (!['learner', 'teacher'].includes(input.audience))
      throw new IdentityError(422, 'EDUCATION_AUDIENCE_INVALID');
    return this.education.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.education.projects.loadActive(c, actor, projectId, 'works.write', true);
        await this.education.projects.load(c, actor, projectId, 'ai.run');
        if (input.audience === 'teacher')
          await this.education.projects.load(c, actor, projectId, 'works.approve');
        const reservation = await this.ai.budget.reserveIn(c, actor, projectId, input.quoteId),
          route = reservation.quote.route as ModelRoute;
        if (
          route.capability !==
            (input.audience === 'learner' ? 'education.learner' : 'education.key') ||
          reservation.quote.chunks !== 1
        )
          throw new IdentityError(422, 'EDUCATION_QUOTE_INVALID');
        const { row, context } = await this.context(
            actor,
            projectId,
            input.learnerRevisionId,
            route,
          ),
          id = randomUUID(),
          request: Request = {
            learnerRevisionId: row.id,
            sourceHash: row.hash,
            contextHash: context.hash,
            route,
          };
        await c.query(
          'INSERT INTO jobs(id,organization_id,project_id,created_by,kind,input,input_hash) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [
            id,
            actor.organizationId,
            projectId,
            actor.userId,
            input.audience === 'learner' ? 'education.learner.generate' : 'education.key.generate',
            JSON.stringify({ items: [row.id] }),
            contentHash(canonicalJson(request)),
          ],
        );
        await c.query(
          'INSERT INTO education_generation(job_id,organization_id,project_id,audience,request,reservation_id) VALUES($1,$2,$3,$4,$5,$6)',
          [
            id,
            actor.organizationId,
            projectId,
            input.audience,
            JSON.stringify(request),
            reservation.id,
          ],
        );
        return { id, fake: true, audience: input.audience };
      },
    );
  }
  get(actor: Actor, id: string) {
    return this.education.projects.run(actor, async (c) => {
      const job = await this.ai.jobs.load(c, actor, id);
      if (!['education.learner.generate', 'education.key.generate'].includes(job.kind))
        throw new IdentityError(404, 'EDUCATION_JOB_NOT_FOUND');
      return (
        await c.query<Generation>(
          'SELECT * FROM education_generation WHERE organization_id=$1 AND job_id=$2',
          [actor.organizationId, id],
        )
      ).rows[0]!;
    });
  }
  async execute(actor: Actor, lease: Lease) {
    return this.education.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        const p = await this.get(actor, lease.id);
        await this.education.projects.loadActive(c, actor, p.project_id, 'works.write', true);
        await this.ai.jobs.fenced(c, actor, lease);
        const { row, context } = await this.context(
          actor,
          p.project_id,
          p.request.learnerRevisionId,
          p.request.route,
        );
        if (context.hash !== p.request.contextHash || row.hash !== p.request.sourceHash)
          throw new IdentityError(409, 'EDUCATION_CONTEXT_STALE');
        let resultId: string;
        let issues: ReturnType<typeof validateEducationPackage> = [];
        if (p.audience === 'learner') {
          const document = structuredClone(row.document);
          document.title += ' · Fake proposal';
          for (const t of document.tasks) {
            t.prompt = document.language.startsWith('ru')
              ? 'Назовите две детали исходной сцены своими словами.'
              : 'Name two details from the source scene in your own words.';
            if (t.answerType === 'choice')
              t.choices = ['A detail from the scene', 'An unrelated detail'];
          }
          const result = await this.education.save(actor, p.project_id, {
            document,
            expectedVersion: 0,
          });
          resultId = result.id;
        } else {
          const key: TeacherKey = {
            schemaVersion: 1,
            learnerRevisionId: row.id,
            learnerHash: row.hash,
            answers: row.document.tasks.flatMap((t) =>
              t.rubric.map((r) => ({
                taskId: t.id,
                answer:
                  t.answerType === 'choice'
                    ? t.choices[0]!
                    : row.document.language.startsWith('ru')
                      ? 'Пример наблюдения из сцены'
                      : 'Example observation from the scene',
                explanation: 'Fake model answer; human educational review required',
                rubricId: r.id,
                points: r.maxPoints,
              })),
            ),
          };
          issues = validateEducationPackage(row.document, key, row.id, row.hash);
          if (issues.some((i) => i.severity === 'error'))
            throw new IdentityError(409, 'EDUCATION_VALIDATION_BLOCKED');
          resultId = (await this.education.saveKey(actor, p.project_id, key)).id;
        }
        await this.ai.jobs.fenced(c, actor, lease);
        await this.ai.budget.finishIn(c, actor, p.reservation_id, 'settle', '0', lease.id);
        await c.query('UPDATE education_generation SET result_id=$2,issues=$3 WHERE job_id=$1', [
          lease.id,
          resultId,
          JSON.stringify(issues),
        ]);
        const result = {
          fake: true,
          audience: p.audience,
          resultId,
          sourceHash: row.hash,
          contextHash: context.hash,
          model: p.request.route.model,
          costMicros: '0',
          issues,
        };
        await c.query("UPDATE jobs SET state='validating' WHERE id=$1", [lease.id]);
        await c.query(
          "UPDATE jobs SET state='completed',result=$2,lease_until=NULL,version=version+1 WHERE id=$1",
          [lease.id, JSON.stringify(result)],
        );
        return result;
      },
    );
  }
}
