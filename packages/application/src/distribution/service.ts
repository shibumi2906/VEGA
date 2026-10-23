import { randomUUID } from 'node:crypto';
import { canonicalJson, contentHash, editionLocale } from '@vega/domain';
import type { PoolClient } from '@vega/persistence';
import { IdentityError, type Actor } from '../identity/service.js';
import { Releases } from '../releases/service.js';
import { enqueueDistributionWebhook } from './webhooks/service.js';
import type { Lease } from '../operations/jobs/service.js';
import {
  ChannelSimulator,
  type Channel,
  type ChannelMetadata,
  type SimulatorScenario,
} from './channel.js';
interface Delivery {
  id: string;
  project_id: string;
  release_id: string;
  job_id: string;
  request_hash: string;
  metadata: ChannelMetadata;
  scenario: SimulatorScenario;
  state: string;
  external_id: string | null;
  attempts: number;
}
export class Distribution {
  readonly channel: Channel;
  constructor(
    readonly releases: Releases,
    channel?: Channel,
  ) {
    this.channel = channel ?? new ChannelSimulator(releases.projects);
  }
  get projects() {
    return this.releases.projects;
  }
  validateMetadata(metadata: ChannelMetadata) {
    if (
      !Number.isInteger(metadata.version) ||
      metadata.version < 1 ||
      typeof metadata.title !== 'string' ||
      !metadata.title.trim() ||
      metadata.title.length > 300 ||
      typeof metadata.description !== 'string' ||
      metadata.description.length > 4000
    )
      throw new IdentityError(422, 'DISTRIBUTION_INPUT_INVALID');
    try {
      editionLocale(metadata.locale);
    } catch {
      throw new IdentityError(422, 'DISTRIBUTION_LOCALE_INVALID');
    }

    if (
      (metadata.ageRating !== undefined &&
        !['all', '12+', '16+', '18+'].includes(metadata.ageRating)) ||
      (metadata.ads !== undefined && typeof metadata.ads !== 'boolean') ||
      [metadata.category, metadata.rights].some(
        (v) => v !== undefined && (typeof v !== 'string' || v.length > 500),
      )
    )
      throw new IdentityError(422, 'DISTRIBUTION_INPUT_INVALID');
  }
  preview(actor: Actor, projectId: string, releaseId: string, metadata: ChannelMetadata) {
    this.validateMetadata(metadata);
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        const release = await this.release(c, actor, projectId, releaseId);
        const issues = this.channel.validate({
          projectId,
          operationId: '',
          requestHash: '',
          artifactHash: release.manifest.artifactHash,
          metadata,
          scenario: 'success',
        });
        return {
          releaseId,
          artifactHash: release.manifest.artifactHash,
          channel: this.channel.id,
          capabilities: this.channel.capabilities(),
          metadata,
          issues,
        };
      },
    );
  }
  list(actor: Actor, projectId: string) {
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.load(c, actor, projectId, 'works.export');
        const rows = (
          await c.query<{ id: string }>(
            'SELECT id FROM distribution_operations WHERE organization_id=$1 AND project_id=$2 ORDER BY created_at DESC,id LIMIT 100',
            [actor.organizationId, projectId],
          )
        ).rows;
        const items = [];
        for (const r of rows) {
          try {
            items.push(await this.load(c, actor, projectId, r.id));
          } catch (e) {
            if (!(e instanceof IdentityError && [403, 404].includes(e.status))) throw e;
          }
        }
        return { items };
      },
    );
  }
  async statistics(actor: Actor, projectId: string, id: string) {
    await this.get(actor, projectId, id);
    const snapshot = await this.channel.statistics(actor, projectId, id);
    await this.get(actor, projectId, id);
    return snapshot;
  }
  async history(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    id: string,
    action: string,
    outcome: string,
    detail: unknown = {},
  ): Promise<void> {
    await c.query(
      'INSERT INTO distribution_history(organization_id,project_id,operation_id,action,outcome,detail) VALUES($1,$2,$3,$4,$5,$6)',
      [actor.organizationId, projectId, id, action, outcome, JSON.stringify(detail)],
    );
    await enqueueDistributionWebhook(c, actor, projectId, id, outcome);
  }
  async release(c: PoolClient, actor: Actor, projectId: string, id: string, active = true) {
    await this.projects.loadActive(c, actor, projectId, 'works.export', true);
    const row = (
      await c.query(
        'SELECT r.*,v.release_id AS revoked FROM releases r LEFT JOIN release_revocations v ON v.release_id=r.id WHERE r.organization_id=$1 AND r.project_id=$2 AND r.id=$3',
        [actor.organizationId, projectId, id],
      )
    ).rows[0];
    if (!row) throw new IdentityError(404, 'DISTRIBUTION_RELEASE_NOT_FOUND');
    await this.releases.artifact(c, actor, projectId, row.candidate_id);
    if (active && row.revoked) throw new IdentityError(409, 'DISTRIBUTION_RELEASE_REVOKED');
    return row;
  }
  async load(c: PoolClient, actor: Actor, projectId: string, id: string, lock = false) {
    const row = (
      await c.query<Delivery>(
        'SELECT * FROM distribution_operations WHERE organization_id=$1 AND project_id=$2 AND id=$3' +
          (lock ? ' FOR UPDATE' : ''),
        [actor.organizationId, projectId, id],
      )
    ).rows[0];
    if (!row) throw new IdentityError(404, 'DISTRIBUTION_NOT_FOUND');
    await this.release(c, actor, projectId, row.release_id, false);
    return row;
  }
  prepare(
    actor: Actor,
    projectId: string,
    releaseId: string,
    id: string,
    metadata: ChannelMetadata,
    scenario: SimulatorScenario = 'success',
  ) {
    this.validateMetadata(metadata);
    if (
      !/^[0-9a-f-]{36}$/i.test(id) ||
      !Number.isInteger(metadata.version) ||
      metadata.version < 1 ||
      typeof metadata.title !== 'string' ||
      !metadata.title.trim() ||
      metadata.title.length > 300 ||
      typeof metadata.description !== 'string' ||
      metadata.description.length > 4000 ||
      !['success', 'timeout-after-commit', 'timeout-before-commit', 'unsupported'].includes(
        scenario,
      )
    )
      throw new IdentityError(422, 'DISTRIBUTION_INPUT_INVALID');
    try {
      editionLocale(metadata.locale);
    } catch {
      throw new IdentityError(422, 'DISTRIBUTION_LOCALE_INVALID');
    }
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.requireApprover(c, actor, projectId);
        await this.projects.identity.requireRecentMfa(actor, c);
        const release = await this.release(c, actor, projectId, releaseId),
          hash = contentHash(
            canonicalJson({ releaseId, metadata, channel: this.channel.id, scenario }),
          );
        const prior = (
          await c.query<Delivery>(
            'SELECT * FROM distribution_operations WHERE organization_id=$1 AND project_id=$2 AND id=$3',
            [actor.organizationId, projectId, id],
          )
        ).rows[0];
        if (prior) {
          if (prior.request_hash !== hash)
            throw new IdentityError(409, 'DISTRIBUTION_OPERATION_CONFLICT');
          return {
            id,
            jobId: prior.job_id,
            state: prior.state,
            simulator: this.channel.capabilities().simulator,
          };
        }
        const issues = this.channel.validate({
          projectId,
          operationId: id,
          requestHash: hash,
          artifactHash: release.manifest.artifactHash,
          metadata,
          scenario,
        });
        if (issues.length) throw new IdentityError(422, 'DISTRIBUTION_UNSUPPORTED');
        const job = randomUUID();
        await c.query(
          "INSERT INTO jobs(id,organization_id,project_id,created_by,kind,input,input_hash) VALUES($1,$2,$3,$4,'distribution.send',$5,$6)",
          [
            job,
            actor.organizationId,
            projectId,
            actor.userId,
            JSON.stringify({ items: [id] }),
            hash,
          ],
        );
        await c.query(
          "INSERT INTO distribution_operations(id,organization_id,project_id,release_id,job_id,request_hash,metadata,scenario,state,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'queued',$9)",
          [
            id,
            actor.organizationId,
            projectId,
            releaseId,
            job,
            hash,
            JSON.stringify(metadata),
            scenario,
            actor.userId,
          ],
        );
        await this.history(c, actor, projectId, id, 'prepare', 'queued', {
          metadataVersion: metadata.version,
          simulator: this.channel.capabilities().simulator,
        });
        return {
          id,
          jobId: job,
          state: 'queued',
          simulator: this.channel.capabilities().simulator,
        };
      },
    );
  }
  async execute(actor: Actor, lease: Lease) {
    const prepared = await this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        const job = await this.releases.jobs.fenced(c, actor, lease),
          row = (
            await c.query<Delivery>(
              'SELECT * FROM distribution_operations WHERE organization_id=$1 AND job_id=$2 FOR UPDATE',
              [actor.organizationId, job.id],
            )
          ).rows[0];
        if (!row) throw new IdentityError(404, 'DISTRIBUTION_NOT_FOUND');
        const release = await this.release(c, actor, row.project_id, row.release_id);
        if (row.state !== 'queued')
          throw new IdentityError(409, 'DISTRIBUTION_RECONCILIATION_REQUIRED');
        await c.query(
          "UPDATE distribution_operations SET state='sending',attempts=attempts+1 WHERE id=$1",
          [row.id],
        );
        await this.history(c, actor, row.project_id, row.id, 'publish', 'sending');
        return { row, artifactHash: release.manifest.artifactHash as string };
      },
    );
    let result: { externalId: string; state: string } | undefined;
    try {
      result = await this.channel.publish(actor, {
        projectId: prepared.row.project_id,
        operationId: prepared.row.id,
        requestHash: prepared.row.request_hash,
        artifactHash: prepared.artifactHash,
        metadata: prepared.row.metadata,
        scenario: prepared.row.scenario,
      });
    } catch {
      /* Unknown outcome must be reconciled, never blind retry. */
    }
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.releases.jobs.fenced(c, actor, lease);
        await c.query('UPDATE distribution_operations SET state=$2,external_id=$3 WHERE id=$1', [
          prepared.row.id,
          result ? 'published' : 'unknown',
          result?.externalId ?? null,
        ]);
        await this.history(
          c,
          actor,
          prepared.row.project_id,
          prepared.row.id,
          'publish',
          result ? 'published' : 'unknown',
          result ?? {},
        );
        if (result) {
          await c.query("UPDATE jobs SET state='validating' WHERE id=$1", [lease.id]);
          await c.query(
            "UPDATE jobs SET state='completed',result=$2,lease_until=NULL,version=version+1 WHERE id=$1",
            [
              lease.id,
              JSON.stringify({
                externalId: result.externalId,
                simulator: this.channel.capabilities().simulator,
              }),
            ],
          );
        } else
          await c.query(
            "UPDATE jobs SET state='reconciliation_required',error_class='unknown_external',lease_until=NULL,version=version+1 WHERE id=$1",
            [lease.id],
          );
        return {
          id: prepared.row.id,
          state: result ? 'published' : 'unknown',
          simulator: this.channel.capabilities().simulator,
        };
      },
    );
  }
  async reconcile(actor: Actor, projectId: string, id: string) {
    await this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      (c) => this.load(c, actor, projectId, id),
    );
    const status = await this.channel.status(actor, projectId, id);
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        const row = await this.load(c, actor, projectId, id, true);
        await c.query('UPDATE distribution_operations SET state=$2,external_id=$3 WHERE id=$1', [
          id,
          status.state,
          status.externalId,
        ]);
        await this.history(c, actor, projectId, id, 'reconcile', status.state, status);
        const job = await this.releases.jobs.load(c, actor, row.job_id);
        if (job.state === 'reconciliation_required')
          await c.query("UPDATE jobs SET state='waiting_user',version=version+1 WHERE id=$1", [
            job.id,
          ]);
        return { ...status, simulator: this.channel.capabilities().simulator };
      },
    );
  }
  async recall(actor: Actor, projectId: string, id: string) {
    await this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.projects.requireApprover(c, actor, projectId);
        await this.projects.identity.requireRecentMfa(actor, c);
        await this.load(c, actor, projectId, id);
      },
    );
    if (!this.channel.capabilities().recall)
      throw new IdentityError(422, 'DISTRIBUTION_RECALL_UNSUPPORTED');
    const status = await this.channel.recall(actor, projectId, id);
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.load(c, actor, projectId, id, true);
        await c.query('UPDATE distribution_operations SET state=$2 WHERE id=$1', [
          id,
          status.state,
        ]);
        await this.history(c, actor, projectId, id, 'recall', status.state, status);
        return status;
      },
    );
  }
  get(actor: Actor, projectId: string, id: string) {
    return this.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        const row = await this.load(c, actor, projectId, id);
        const history = (
          await c.query(
            'SELECT action,outcome,detail,created_at FROM distribution_history WHERE organization_id=$1 AND project_id=$2 AND operation_id=$3 ORDER BY id',
            [actor.organizationId, projectId, id],
          )
        ).rows;
        return { ...row, history, simulator: this.channel.capabilities().simulator };
      },
    );
  }
}
