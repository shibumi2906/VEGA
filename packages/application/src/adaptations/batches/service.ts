import { DirectorGeneration } from '../../ai/director/service.js';
import { randomUUID } from 'node:crypto';
import { canonicalJson, contentHash, resolveRoute } from '@vega/domain';
import type { PoolClient } from '@vega/persistence';
import { IdentityError, type Actor } from '../../identity/service.js';
import { buildContext } from '../../ai/context/manifest.js';
import { AiService } from '../../ai/service.js';
import { ScreenplayGeneration } from '../../ai/screenplay/service.js';

export const generationFormats = [
  { id: 'screenplay', available: true },
  { id: 'director', available: true },
  ...['book', 'comic', 'manhwa', 'game', 'animation', 'video'].map((id) => ({
    id,
    available: false,
  })),
];
export class GenerationBatches {
  constructor(readonly ai: AiService) {}
  async viewIn(c: PoolClient, actor: Actor, projectId: string, id: string) {
    const row = (
      await c.query(
        'SELECT * FROM generation_batches WHERE organization_id=$1 AND project_id=$2 AND id=$3',
        [actor.organizationId, projectId, id],
      )
    ).rows[0];
    if (!row) throw new IdentityError(404, 'BATCH_NOT_FOUND');
    const job = await this.ai.jobs.load(c, actor, row.screenplay_job_id);
    const child = (
      await c.query('SELECT job_id FROM generation_batch_children WHERE batch_id=$1', [row.id])
    ).rows[0];
    const childJob = child ? await this.ai.jobs.load(c, actor, child.job_id) : null;
    return {
      id: row.id,
      quoteId: row.quote_id,
      formats: row.formats,
      fake: true,
      jobs: [
        {
          id: job.id,
          format: 'screenplay',
          dependsOn: [],
          state: job.state,
          error: job.error_class,
        },
        ...(row.formats.includes('director')
          ? [
              {
                id: childJob?.id ?? row.director_job_id ?? row.id + '-director',
                format: 'director',
                dependsOn: [job.id],
                state:
                  childJob?.state ??
                  (['failed', 'cancelled'].includes(job.state) ? 'blocked' : 'waiting_source'),
                error: childJob?.error_class ?? null,
              },
            ]
          : []),
      ],
      directorPriceMicros: '0',
      partialSuccess:
        job.state === 'completed' &&
        row.formats.includes('director') &&
        childJob?.state !== 'completed',
    };
  }
  advance(actor: Actor, screenplayJobId: string) {
    return this.ai.works.projects.run(actor, async (c) => {
      const rows = (
        await c.query(
          "SELECT * FROM generation_batches WHERE organization_id=$1 AND screenplay_job_id=$2 AND formats ? 'director'",
          [actor.organizationId, screenplayJobId],
        )
      ).rows;
      for (const row of rows) {
        await this.ai.works.projects.load(c, actor, row.project_id, 'works.write', true);
        if (
          (await c.query('SELECT 1 FROM generation_batch_children WHERE batch_id=$1', [row.id]))
            .rowCount
        )
          continue;
        const job = await this.ai.jobs.load(c, actor, screenplayJobId);
        if (job.state !== 'completed') continue;
        const task = await this.ai.load(c, actor, screenplayJobId);
        if (!task.result_nodes) continue;
        // Materialize the generated candidate on its own working branch; the user's HEAD and approved pointer stay untouched.
        const branchId = randomUUID(),
          scope = { ...task.request.scope, branchId };
        await c.query(
          'INSERT INTO work_branches(id,organization_id,project_id,work_id,name) VALUES($1,$2,$3,$4,$5)',
          [
            branchId,
            actor.organizationId,
            row.project_id,
            scope.workId,
            'batch-proposal-' + row.id,
          ],
        );
        const source = await this.ai.works.repository.snapshot(c, scope, null, task.result_nodes, [
          task.request.revisionId,
        ]);
        const child = await new DirectorGeneration(this.ai).createIn(
          c,
          actor,
          scope,
          source.id,
          row.director_job_id ?? randomUUID(),
        );
        await c.query(
          'INSERT INTO generation_batch_children(batch_id,organization_id,project_id,job_id) VALUES($1,$2,$3,$4)',
          [row.id, actor.organizationId, row.project_id, child.id],
        );
      }
      return { batches: rows.length };
    });
  }
  get(actor: Actor, projectId: string, id: string) {
    return this.ai.works.projects.run(actor, (c) => this.viewIn(c, actor, projectId, id));
  }
  start(
    actor: Actor,
    projectId: string,
    input: { key: string; planId: string; quoteId: string; formats: string[] },
  ) {
    if (
      !input.key?.trim() ||
      input.key.length > 100 ||
      !input.formats.includes('screenplay') ||
      new Set(input.formats).size !== input.formats.length ||
      input.formats.some((id) => !generationFormats.some((f) => f.id === id && f.available))
    )
      throw new IdentityError(422, 'BATCH_FORMAT_UNAVAILABLE');
    const hash = contentHash(canonicalJson(input));
    return this.ai.works.projects.run(actor, async (c) => {
      await this.ai.works.projects.load(c, actor, projectId, 'works.write', true);
      const prior = (
        await c.query(
          'SELECT id,request_hash FROM generation_batches WHERE organization_id=$1 AND project_id=$2 AND batch_key=$3',
          [actor.organizationId, projectId, input.key],
        )
      ).rows[0];
      if (prior) {
        if (prior.request_hash !== hash) throw new IdentityError(409, 'BATCH_KEY_CONFLICT');
        return this.viewIn(c, actor, projectId, prior.id);
      }
      if (input.formats.includes('director'))
        buildContext(
          [],
          resolveRoute('director.plan-fake-1', 'director.plan'),
          await this.ai.policy(c, actor),
        );
      const job = await new ScreenplayGeneration(this.ai).startIn(
          c,
          actor,
          projectId,
          input.planId,
          input.quoteId,
        ),
        id = randomUUID();
      await c.query(
        'INSERT INTO generation_batches(id,organization_id,project_id,batch_key,request_hash,plan_id,quote_id,screenplay_job_id,formats) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [
          id,
          actor.organizationId,
          projectId,
          input.key,
          hash,
          input.planId,
          input.quoteId,
          job.id,
          JSON.stringify(input.formats),
        ],
      );
      return this.viewIn(c, actor, projectId, id);
    });
  }
}
