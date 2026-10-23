import { randomUUID } from 'node:crypto';
import type { Projects } from '../projects/service.js';
import type { Actor } from '../identity/service.js';
export interface ChannelMetadata {
  version: number;
  title: string;
  locale: string;
  description: string;
  category?: string;
  ageRating?: 'all' | '12+' | '16+' | '18+';
  ads?: boolean;
  rights?: string;
}
export type SimulatorScenario =
  'success' | 'timeout-after-commit' | 'timeout-before-commit' | 'unsupported';
export interface PublishInput {
  projectId: string;
  operationId: string;
  requestHash: string;
  artifactHash: string;
  metadata: ChannelMetadata;
  scenario: SimulatorScenario;
}
export interface Channel {
  readonly id: string;
  capabilities(): {
    simulator: boolean;
    publish: boolean;
    recall: boolean;
    statistics: boolean;
    idempotency: boolean;
    advertising?: boolean;
    monetization?: boolean;
    feed?: boolean;
  };
  validate(input: PublishInput): string[];
  publish(actor: Actor, input: PublishInput): Promise<{ externalId: string; state: string }>;
  status(
    actor: Actor,
    projectId: string,
    operationId: string,
  ): Promise<{ externalId: string | null; state: string }>;
  recall(
    actor: Actor,
    projectId: string,
    operationId: string,
  ): Promise<{ externalId: string | null; state: string }>;
  statistics(
    actor: Actor,
    projectId: string,
    operationId: string,
  ): Promise<import('./statistics/service.js').StatisticsSnapshot>;
}
export class ChannelSimulator implements Channel {
  readonly id = 'vega-channel-simulator-1';
  constructor(readonly projects: Projects) {}
  capabilities() {
    return {
      simulator: true,
      publish: true,
      recall: true,
      statistics: true,
      idempotency: true,
      advertising: false,
      monetization: false,
      feed: false,
    };
  }
  validate(input: PublishInput) {
    return input.scenario === 'unsupported' || input.metadata.ads === true
      ? ['CHANNEL_CAPABILITY_UNSUPPORTED']
      : [];
  }
  async publish(actor: Actor, input: PublishInput) {
    if (this.validate(input).length) throw new Error('CHANNEL_CAPABILITY_UNSUPPORTED');
    if (input.scenario === 'timeout-before-commit') throw new Error('CHANNEL_OUTCOME_UNKNOWN');
    const effect = await this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, input.projectId, 'works.export');
      await c.query(
        "INSERT INTO channel_simulator_effects(operation_id,organization_id,project_id,external_id,request_hash,state,artifact_hash) VALUES($1,$2,$3,$4,$5,'published',$6) ON CONFLICT DO NOTHING",
        [
          input.operationId,
          actor.organizationId,
          input.projectId,
          randomUUID(),
          input.requestHash,
          input.artifactHash,
        ],
      );
      const row = (
        await c.query(
          'SELECT * FROM channel_simulator_effects WHERE organization_id=$1 AND project_id=$2 AND operation_id=$3',
          [actor.organizationId, input.projectId, input.operationId],
        )
      ).rows[0];
      if (!row || row.request_hash !== input.requestHash)
        throw new Error('CHANNEL_OPERATION_CONFLICT');
      return { externalId: row.external_id as string, state: row.state as string };
    });
    if (input.scenario === 'timeout-after-commit') throw new Error('CHANNEL_OUTCOME_UNKNOWN');
    return effect;
  }
  status(actor: Actor, projectId: string, operationId: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.export');
      const row = (
        await c.query(
          'SELECT external_id,state FROM channel_simulator_effects WHERE organization_id=$1 AND project_id=$2 AND operation_id=$3',
          [actor.organizationId, projectId, operationId],
        )
      ).rows[0];
      return {
        externalId: (row?.external_id as string | undefined) ?? null,
        state: (row?.state as string | undefined) ?? 'not_found',
      };
    });
  }
  recall(actor: Actor, projectId: string, operationId: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.export');
      await c.query(
        "UPDATE channel_simulator_effects SET state='recalled' WHERE organization_id=$1 AND project_id=$2 AND operation_id=$3",
        [actor.organizationId, projectId, operationId],
      );
      const row = (
        await c.query(
          'SELECT external_id,state FROM channel_simulator_effects WHERE organization_id=$1 AND project_id=$2 AND operation_id=$3',
          [actor.organizationId, projectId, operationId],
        )
      ).rows[0];
      return {
        externalId: (row?.external_id as string | undefined) ?? null,
        state: (row?.state as string | undefined) ?? 'not_found',
      };
    });
  }
  async statistics(actor: Actor, projectId: string, operationId: string) {
    const status = await this.status(actor, projectId, operationId);
    return {
      simulator: true,
      state: status.state,
      asOf: new Date().toISOString(),
      availability: 'unavailable' as const,
      metrics: [],
    };
  }
}
