import { randomUUID } from 'node:crypto';
import { canonicalJson, contentHash } from '@vega/domain';
import type { PoolClient } from '@vega/persistence';
import { Projects } from '../../projects/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
import { AiBudget } from '../../ai/budget/service.js';
export interface Job {
  kind: string;
  id: string;
  organization_id: string;
  project_id: string;
  operation_id: string;
  state: string;
  input: { items: string[]; mode?: 'release-pack'; requestId?: string };
  input_hash: string;
  version: number;
  lease_owner: string | null;
  lease_until: Date | null;
  lease_valid?: boolean;
  fencing_token: string;
  attempt: number;
  max_attempts: number;
  result: unknown;
  error_class: string | null;
}
export interface Lease {
  id: string;
  workerId: string;
  token: string;
}
export type JobSummary = Pick<
  Job,
  | 'id'
  | 'kind'
  | 'project_id'
  | 'state'
  | 'version'
  | 'attempt'
  | 'max_attempts'
  | 'error_class'
  | 'result'
> & { total: number; completed: number };
export class Jobs {
  constructor(readonly projects: Projects) {}
  async releaseLocalBudget(c: PoolClient, actor: Actor, job: Pick<Job, 'id' | 'kind'>) {
    if (job.kind === 'localization.translate') {
      const row = (
        await c.query(
          'SELECT reservation_id FROM localization_jobs WHERE organization_id=$1 AND job_id=$2',
          [actor.organizationId, job.id],
        )
      ).rows[0];
      if (row) await new AiBudget(this.projects).finishIn(c, actor, row.reservation_id, 'release');
      return;
    }
    if (
      ![
        'visual.generate',
        'coloring.generate',
        'education.learner.generate',
        'education.key.generate',
      ].includes(job.kind)
    )
      return;
    if (
      job.kind === 'visual.generate' &&
      (
        await c.query(
          'SELECT 1 FROM provider_requests WHERE organization_id=$1 AND job_id=$2 AND simulator=false',
          [actor.organizationId, job.id],
        )
      ).rowCount
    )
      return;
    const row = (
      await c.query<{ reservation_id: string }>(
        `SELECT reservation_id FROM ${job.kind === 'visual.generate' ? 'visual_proposals' : job.kind === 'coloring.generate' ? 'coloring_proposals' : 'education_generation'} WHERE organization_id=$1 AND job_id=$2`,
        [actor.organizationId, job.id],
      )
    ).rows[0];
    if (row) await new AiBudget(this.projects).finishIn(c, actor, row.reservation_id, 'release');
  }
  async create(actor: Actor, projectId: string, items: string[]) {
    if (
      !Array.isArray(items) ||
      !items.length ||
      items.length > 100 ||
      items.some((x) => typeof x !== 'string' || x.length > 10000)
    )
      throw new IdentityError(422, 'JOB_INPUT_INVALID');
    return this.projects.run(actor, async (c) => {
      const p = await this.projects.load(c, actor, projectId, 'works.write');
      if (p.status !== 'active') throw new IdentityError(409, 'PROJECT_NOT_ACTIVE');
      const id = randomUUID(),
        input = { items };
      await c.query(
        `INSERT INTO jobs(id,organization_id,project_id,created_by,kind,input,input_hash) VALUES($1,$2,$3,$4,'safe.checksum',$5,$6)`,
        [
          id,
          actor.organizationId,
          projectId,
          actor.userId,
          JSON.stringify(input),
          contentHash(canonicalJson(input)),
        ],
      );
      return { id, state: 'queued' };
    });
  }
  async load(c: PoolClient, actor: Actor, id: string, write = false) {
    const job = (
      await c.query<Job>(
        'SELECT *,lease_until>clock_timestamp() AS lease_valid FROM jobs WHERE organization_id=$1 AND id=$2' +
          (write ? ' FOR UPDATE' : ''),
        [actor.organizationId, id],
      )
    ).rows[0];
    if (!job) throw new IdentityError(404, 'JOB_NOT_FOUND');
    await this.projects.load(
      c,
      actor,
      job.project_id,
      write
        ? [
            'screenplay.export',
            'director.export',
            'book.export',
            'studio.export',
            'release.build',
            'distribution.send',
          ].includes(job.kind)
          ? 'works.export'
          : [
                'ai.generate',
                'localization.translate',
                'director.generate',
                'visual.generate',
                'coloring.generate',
                'education.learner.generate',
                'education.key.generate',
              ].includes(job.kind)
            ? 'ai.run'
            : 'works.write'
        : 'works.read',
    );
    await this.authorizeContent(c, actor, job, write);
    return job;
  }
  async authorizeContent(
    c: PoolClient,
    actor: Actor,
    job: Pick<Job, 'id' | 'kind' | 'project_id'>,
    write: boolean,
  ) {
    if (job.kind === 'visual.generate') {
      const { rows } = await c.query(
        "SELECT input->'comic' AS comic FROM jobs WHERE organization_id=$1 AND id=$2",
        [actor.organizationId, job.id],
      );
      const comic = rows[0]?.comic;
      if (comic) {
        const scope = {
          organizationId: actor.organizationId,
          projectId: job.project_id,
          workId: comic.workId,
          branchId: comic.branchId,
        };
        const principal = this.projects.principal(actor);
        await this.projects.access.require(c, principal, 'works.read', scope);
        if (write) await this.projects.access.require(c, principal, 'works.write', scope);
      }
    }
    if (job.kind === 'localization.translate') {
      const row = (
        await c.query(
          'SELECT s.work_id,s.branch_id FROM localization_jobs j JOIN localization_sources s ON s.id=j.source_id WHERE j.organization_id=$1 AND j.project_id=$2 AND j.job_id=$3',
          [actor.organizationId, job.project_id, job.id],
        )
      ).rows[0];
      if (!row) throw new IdentityError(404, 'JOB_CONTENT_NOT_FOUND');
      const scope = {
        organizationId: actor.organizationId,
        projectId: job.project_id,
        workId: row.work_id,
        branchId: row.branch_id,
      };
      await this.projects.access.require(c, this.projects.principal(actor), 'works.read', scope);
      if (write) {
        await this.projects.access.require(c, this.projects.principal(actor), 'works.write', scope);
        await this.projects.access.require(c, this.projects.principal(actor), 'ai.run', scope);
      }
      return;
    }
    if (job.kind === 'release.build' || job.kind === 'distribution.send') {
      await this.projects.load(c, actor, job.project_id, 'works.export');
      const query =
        job.kind === 'release.build'
          ? `SELECT l.document FROM release_builds b JOIN jobs j ON j.id=b.job_id
               JOIN release_preflights p ON p.id=b.preflight_id JOIN layout_versions l ON l.id=p.layout_id
               WHERE b.organization_id=$1 AND b.job_id=$2
                 AND j.input->>'mode' IS DISTINCT FROM 'release-pack'
             UNION ALL
             SELECT l.document FROM jobs j JOIN releases r ON r.organization_id=j.organization_id
               AND r.project_id=j.project_id AND (j.input->'items') ? r.id::text
               JOIN release_builds b ON b.job_id=r.candidate_id
               JOIN release_preflights p ON p.id=b.preflight_id JOIN layout_versions l ON l.id=p.layout_id
               WHERE j.organization_id=$1 AND j.id=$2 AND j.input->>'mode'='release-pack'`
          : 'SELECT l.document FROM distribution_operations d JOIN releases r ON r.id=d.release_id JOIN release_builds b ON b.job_id=r.candidate_id JOIN release_preflights p ON p.id=b.preflight_id JOIN layout_versions l ON l.id=p.layout_id WHERE d.organization_id=$1 AND d.job_id=$2';
      const { rows } = await c.query(query, [actor.organizationId, job.id]);
      if (!rows.length) throw new IdentityError(404, 'JOB_CONTENT_NOT_FOUND');
      for (const row of rows)
        for (const story of row.document.stories)
          for (const block of story.blocks) {
            const scope = {
              organizationId: actor.organizationId,
              projectId: job.project_id,
              workId: block.source.workId,
              branchId: block.source.branchId,
            };
            await this.projects.access.require(
              c,
              this.projects.principal(actor),
              'works.read',
              scope,
            );
            await this.projects.access.require(
              c,
              this.projects.principal(actor),
              'works.export',
              scope,
            );
          }
      return;
    }
    if (job.kind === 'studio.export') {
      await this.projects.load(c, actor, job.project_id, 'works.export');
      const row = (
        await c.query(
          'SELECT document FROM studio_exports WHERE organization_id=$1 AND job_id=$2',
          [actor.organizationId, job.id],
        )
      ).rows[0];
      if (!row) throw new IdentityError(404, 'JOB_CONTENT_NOT_FOUND');
      if (row.document.kind === 'education-teacher')
        await this.projects.load(c, actor, job.project_id, 'works.approve');
      for (const ref of row.document.content.sourceRefs ?? [])
        if (ref.kind === 'director' || ref.kind === 'revision') {
          const scope = {
            organizationId: actor.organizationId,
            projectId: job.project_id,
            workId: ref.workId,
          };
          await this.projects.access.require(
            c,
            this.projects.principal(actor),
            'works.read',
            scope,
          );
          if (row.document.kind === 'publication')
            await this.projects.access.require(
              c,
              this.projects.principal(actor),
              'works.export',
              scope,
            );
        }
      for (const panel of row.document.kind === 'storyboard' ? row.document.content.panels : []) {
        const ref = panel.source;
        await this.projects.access.require(c, this.projects.principal(actor), 'works.read', {
          organizationId: actor.organizationId,
          projectId: job.project_id,
          workId: ref.workId,
        });
      }
      for (const task of row.document.content.learner?.tasks ?? [])
        for (const ref of task.sources)
          if (ref.kind === 'revision' || ref.kind === 'director')
            await this.projects.access.require(c, this.projects.principal(actor), 'works.read', {
              organizationId: actor.organizationId,
              projectId: job.project_id,
              workId: ref.workId,
            });
      for (const mapping of row.document.content.panelSources ?? []) {
        const ref = mapping.source;
        if (ref.kind === 'revision' || ref.kind === 'director')
          await this.projects.access.require(c, this.projects.principal(actor), 'works.read', {
            organizationId: actor.organizationId,
            projectId: job.project_id,
            workId: ref.workId,
          });
      }
      return;
    }
    if (
      [
        'visual.generate',
        'coloring.generate',
        'education.learner.generate',
        'education.key.generate',
      ].includes(job.kind)
    ) {
      if (job.kind === 'education.key.generate')
        await this.projects.load(c, actor, job.project_id, 'works.approve');
      if (job.kind.startsWith('education.')) {
        const row = (
          await c.query(
            `SELECT d.document FROM education_generation g JOIN education_documents d ON d.id=(g.request->>'learnerRevisionId')::uuid AND d.organization_id=g.organization_id AND d.project_id=g.project_id WHERE g.organization_id=$1 AND g.job_id=$2`,
            [actor.organizationId, job.id],
          )
        ).rows[0];
        if (!row) throw new IdentityError(404, 'JOB_CONTENT_NOT_FOUND');
        for (const task of row.document.tasks)
          for (const ref of task.sources)
            if (ref.kind === 'revision' || ref.kind === 'director')
              await this.projects.access.require(c, this.projects.principal(actor), 'works.read', {
                organizationId: actor.organizationId,
                projectId: job.project_id,
                workId: ref.workId,
              });
      }
      await this.projects.access.require(
        c,
        this.projects.principal(actor),
        write ? 'works.write' : 'works.read',
        { organizationId: actor.organizationId, projectId: job.project_id },
      );
      return;
    }
    if (
      ![
        'screenplay.export',
        'ai.generate',
        'localization.translate',
        'director.generate',
        'director.export',
        'book.export',
      ].includes(job.kind)
    )
      return;
    const query =
      job.kind === 'book.export'
        ? 'SELECT work_id FROM book_exports WHERE job_id=$1 AND organization_id=$2 AND project_id=$3'
        : job.kind === 'director.export'
          ? 'SELECT work_id FROM director_exports WHERE job_id=$1 AND organization_id=$2 AND project_id=$3'
          : job.kind === 'screenplay.export'
            ? 'SELECT work_id FROM screenplay_exports WHERE job_id=$1 AND organization_id=$2 AND project_id=$3'
            : job.kind === 'director.generate'
              ? 'SELECT work_id FROM director_proposals WHERE job_id=$1 AND organization_id=$2 AND project_id=$3'
              : 'SELECT work_id FROM ai_tasks WHERE job_id=$1 AND organization_id=$2 AND project_id=$3';
    const row = (
      await c.query<{ work_id: string }>(query, [job.id, actor.organizationId, job.project_id])
    ).rows[0];
    if (!row) throw new IdentityError(404, 'JOB_CONTENT_NOT_FOUND');
    const scope = {
        organizationId: actor.organizationId,
        projectId: job.project_id,
        workId: row.work_id,
      },
      principal = this.projects.principal(actor);
    if (write)
      await this.projects.access.require(
        c,
        principal,
        [
          'screenplay.export',
          'director.export',
          'book.export',
          'studio.export',
          'release.build',
          'distribution.send',
        ].includes(job.kind)
          ? 'works.export'
          : 'ai.run',
        scope,
      );
    await this.projects.access.require(
      c,
      principal,
      write &&
        [
          'ai.generate',
          'localization.translate',
          'director.generate',
          'visual.generate',
          'coloring.generate',
          'education.learner.generate',
          'education.key.generate',
        ].includes(job.kind)
        ? 'works.write'
        : 'works.read',
      scope,
    );
    if (job.kind === 'ai.generate') {
      const request = (
        await c.query('SELECT request FROM ai_tasks WHERE job_id=$1 AND organization_id=$2', [
          job.id,
          actor.organizationId,
        ])
      ).rows[0]?.request;
      for (const ref of request?.sourceRefs ?? []) {
        if (ref.projectId !== job.project_id)
          throw new IdentityError(422, 'AI_SOURCE_SCOPE_INVALID');
        await this.projects.access.require(c, principal, 'works.read', {
          organizationId: actor.organizationId,
          projectId: job.project_id,
          workId: ref.workId,
        });
      }
    }
  }
  async list(actor: Actor, projectId: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      const rows = (
        await c.query<JobSummary>(
          `SELECT j.id,j.kind,j.project_id,j.state,j.version,j.attempt,j.max_attempts,j.error_class,j.result,jsonb_array_length(j.input->'items') AS total,(SELECT count(*)::int FROM job_steps s WHERE s.job_id=j.id) AS completed FROM jobs j WHERE organization_id=$1 AND project_id=$2 ORDER BY created_at DESC,id LIMIT 50`,
          [actor.organizationId, projectId],
        )
      ).rows;
      const items = [];
      for (const row of rows) {
        try {
          await this.authorizeContent(c, actor, row, false);
          items.push(row);
        } catch (error) {
          if (error instanceof IdentityError && error.status === 403) continue;
          throw error;
        }
      }
      return { items };
    });
  }
  async get(actor: Actor, id: string) {
    return this.projects.run(actor, async (c) => {
      const j = await this.load(c, actor, id);
      const steps = (
        await c.query(
          'SELECT step,output_hash,checkpoint FROM job_steps WHERE job_id=$1 ORDER BY step',
          [id],
        )
      ).rows;
      return {
        ...j,
        input: undefined,
        input_hash: undefined,
        lease_owner: undefined,
        steps,
        providerRequests: (
          await c.query(
            'SELECT id,step,status,external_id,response,simulator FROM provider_requests WHERE job_id=$1 ORDER BY step',
            [id],
          )
        ).rows,
        partial: steps.length > 0 && j.state !== 'completed',
      };
    });
  }
  async claim(actor: Actor, workerId: string, leaseMs = 30000, jobId?: string) {
    if (!Number.isInteger(leaseMs) || leaseMs < 10 || leaseMs > 60000)
      throw new IdentityError(422, 'LEASE_INVALID');
    return this.projects.run(actor, async (c) => {
      const candidates = (
        await c.query<Job>(
          "SELECT * FROM jobs WHERE organization_id=$1 AND ($2::uuid IS NULL OR id=$2) AND state IN ('queued','retry_wait','running') AND next_attempt_at<=clock_timestamp() AND (lease_until IS NULL OR lease_until<clock_timestamp()) ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 100",
          [actor.organizationId, jobId ?? null],
        )
      ).rows;
      for (const j of candidates) {
        try {
          await this.projects.load(
            c,
            actor,
            j.project_id,
            [
              'screenplay.export',
              'director.export',
              'book.export',
              'studio.export',
              'release.build',
              'distribution.send',
            ].includes(j.kind)
              ? 'works.export'
              : [
                    'ai.generate',
                    'localization.translate',
                    'director.generate',
                    'visual.generate',
                    'coloring.generate',
                    'education.learner.generate',
                    'education.key.generate',
                  ].includes(j.kind)
                ? 'ai.run'
                : 'works.write',
          );
          await this.authorizeContent(c, actor, j, true);
        } catch (error) {
          if (error instanceof IdentityError && error.status === 403) continue;
          throw error;
        }
        if (j.attempt >= j.max_attempts) {
          await this.releaseLocalBudget(c, actor, j);
          await c.query(
            "UPDATE jobs SET state='failed',error_class='attempt_limit',lease_until=NULL,version=version+1 WHERE id=$1",
            [j.id],
          );
          continue;
        }
        if (['queued', 'retry_wait'].includes(j.state))
          await c.query("UPDATE jobs SET state='policy_check' WHERE id=$1", [j.id]);
        const row = (
          await c.query<Job>(
            "UPDATE jobs SET state='running',lease_owner=$2,lease_until=clock_timestamp()+$3*interval '1 millisecond',fencing_token=fencing_token+1,attempt=attempt+1,version=version+1,updated_at=clock_timestamp() WHERE id=$1 RETURNING *",
            [j.id, workerId, leaseMs],
          )
        ).rows[0]!;
        await c.query(
          'INSERT INTO job_attempts(organization_id,job_id,attempt,worker_id,fencing_token) VALUES($1,$2,$3,$4,$5)',
          [actor.organizationId, j.id, row.attempt, workerId, row.fencing_token],
        );
        return row;
      }
      return null;
    });
  }
  async fenced(c: PoolClient, actor: Actor, lease: Lease) {
    const j = await this.load(c, actor, lease.id, true);
    if (
      j.state !== 'running' ||
      j.lease_owner !== lease.workerId ||
      j.fencing_token !== lease.token ||
      !j.lease_valid
    )
      throw new IdentityError(409, 'STALE_JOB_LEASE');
    return j;
  }
  async heartbeat(actor: Actor, lease: Lease) {
    return this.projects.run(actor, async (c) => {
      await this.fenced(c, actor, lease);
      await c.query(
        "UPDATE jobs SET lease_until=clock_timestamp()+interval '30 seconds' WHERE id=$1",
        [lease.id],
      );
    });
  }
  async step(actor: Actor, lease: Lease, step: number) {
    return this.projects.run(actor, async (c) => {
      const j = await this.fenced(c, actor, lease);
      if (!Number.isInteger(step) || step < 0 || step >= j.input.items.length)
        throw new IdentityError(422, 'JOB_STEP_INVALID');
      const prior = (
        await c.query('SELECT * FROM job_steps WHERE job_id=$1 AND step=$2', [j.id, step])
      ).rows[0];
      if (prior) return prior;
      const count = Number(
        (await c.query('SELECT count(*) AS n FROM job_steps WHERE job_id=$1', [j.id])).rows[0].n,
      );
      if (step !== count) throw new IdentityError(409, 'JOB_STEP_GAP');
      const hash = contentHash(j.input.items[step]!);
      await c.query(
        'INSERT INTO job_steps(organization_id,job_id,step,input_hash,output_hash,checkpoint,fencing_token) VALUES($1,$2,$3,$4,$4,$5,$6)',
        [
          actor.organizationId,
          j.id,
          step,
          hash,
          JSON.stringify({ index: step, hash }),
          lease.token,
        ],
      );
      await c.query('UPDATE jobs SET version=version+1,updated_at=clock_timestamp() WHERE id=$1', [
        j.id,
      ]);
      return { step, output_hash: hash };
    });
  }
  async complete(actor: Actor, lease: Lease) {
    return this.projects.run(actor, async (c) => {
      const j = await this.fenced(c, actor, lease);
      await c.query("UPDATE jobs SET state='validating' WHERE id=$1", [j.id]);
      const outputs = (
        await c.query<{ output_hash: string }>(
          'SELECT output_hash FROM job_steps WHERE job_id=$1 ORDER BY step',
          [j.id],
        )
      ).rows;
      if (outputs.length !== j.input.items.length)
        throw new IdentityError(409, 'JOB_STEPS_INCOMPLETE');
      const result = { hashes: outputs.map((x) => x.output_hash) };
      await c.query(
        "UPDATE jobs SET state='completed',result=$2,lease_until=NULL,version=version+1,updated_at=clock_timestamp() WHERE id=$1",
        [j.id, JSON.stringify(result)],
      );
      return result;
    });
  }
}
