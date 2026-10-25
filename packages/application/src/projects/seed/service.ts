import { randomUUID } from 'node:crypto';
import type { PoolClient } from '@vega/persistence';
import { Projects } from '../service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
import { normalizeShortFormBrief, type ShortFormBrief } from '@vega/domain';
export interface SeedInput {
  synopsis: string;
  world?: string;
  characters?: string;
  inputs?: string[];
  brief?: Partial<ShortFormBrief>;
}
export class Seeds {
  constructor(readonly projects: Projects) {}
  async create(actor: Actor, projectId: string, input: SeedInput, allowEmptyForGeneration = false) {
    return this.projects.run(actor, (c) =>
      this.createIn(c, actor, projectId, input, allowEmptyForGeneration),
    );
  }
  async createIn(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    input: SeedInput,
    allowEmptyForGeneration = false,
  ) {
    if (input.brief !== undefined) {
      try {
        input = { ...input, brief: normalizeShortFormBrief(input.brief) };
      } catch {
        throw new IdentityError(422, 'SHORT_FORM_BRIEF_INVALID');
      }
      if (typeof input.synopsis !== 'string' || !input.synopsis.trim())
        throw new IdentityError(422, 'SHORT_FORM_TOPIC_REQUIRED');
    }
    if (
      typeof input.synopsis !== 'string' ||
      (!allowEmptyForGeneration && !input.synopsis.trim()) ||
      input.synopsis.length > 100000 ||
      (input.world?.length ?? 0) > 100000 ||
      (input.characters?.length ?? 0) > 100000 ||
      (input.inputs?.length ?? 0) > 100
    )
      throw new IdentityError(422, 'SEED_INVALID');
    const p = await this.projects.load(c, actor, projectId, 'works.write', true);
    if (p.status !== 'active') throw new IdentityError(409, 'PROJECT_NOT_ACTIVE');
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,44))', [projectId]);
    const version = Number(
      (
        await c.query(
          'SELECT coalesce(max(version),0)+1 AS n FROM project_seeds WHERE project_id=$1',
          [projectId],
        )
      ).rows[0].n,
    );
    const id = randomUUID();
    await c.query(
      'INSERT INTO project_seeds(id,organization_id,project_id,version,data,author_id) VALUES($1,$2,$3,$4,$5,$6)',
      [
        id,
        actor.organizationId,
        projectId,
        version,
        JSON.stringify({ ...input, origin: 'user' }),
        actor.userId,
      ],
    );
    for (const ref of [...new Set(input.inputs ?? [])])
      await c.query(
        'INSERT INTO seed_inputs(organization_id,project_id,seed_id,asset_version_id) VALUES($1,$2,$3,$4)',
        [actor.organizationId, projectId, id, ref],
      );
    return { id, version };
  }
  async list(actor: Actor, projectId: string) {
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.read');
      return {
        seeds: (
          await c.query(
            'SELECT id,version,data,author_id FROM project_seeds WHERE project_id=$1 ORDER BY version DESC LIMIT 50',
            [projectId],
          )
        ).rows,
        assumptions: (
          await c.query(
            'SELECT a.*,v.id AS version_id,v.version,v.statement,v.decision,v.reason,v.author_id FROM assumptions a JOIN LATERAL (SELECT * FROM assumption_versions WHERE assumption_id=a.id ORDER BY version DESC LIMIT 1) v ON true WHERE a.project_id=$1 ORDER BY a.id LIMIT 200',
            [projectId],
          )
        ).rows,
      };
    });
  }
  async propose(
    actor: Actor,
    projectId: string,
    input: {
      seedId: string;
      origin: 'ai' | 'user';
      source: string;
      significant: boolean;
      statement: string;
    },
  ) {
    if (
      !['ai', 'user'].includes(input.origin) ||
      !input.source?.trim() ||
      input.source.length > 500 ||
      !input.statement?.trim() ||
      input.statement.length > 10000 ||
      typeof input.significant !== 'boolean'
    )
      throw new IdentityError(422, 'ASSUMPTION_INVALID');
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.write', true);
      const id = randomUUID();
      await c.query(
        'INSERT INTO assumptions(id,organization_id,project_id,seed_id,origin,source,significant) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [
          id,
          actor.organizationId,
          projectId,
          input.seedId,
          input.origin,
          input.source,
          input.significant,
        ],
      );
      await c.query(
        "INSERT INTO assumption_versions(id,organization_id,project_id,assumption_id,version,statement,decision,reason,author_id) VALUES($1,$2,$3,$4,1,$5,'proposed','Initial proposal',$6)",
        [randomUUID(), actor.organizationId, projectId, id, input.statement, actor.userId],
      );
      return { id, version: 1 };
    });
  }
  async decide(
    actor: Actor,
    projectId: string,
    id: string,
    input: {
      expectedVersion: number;
      decision: 'accepted' | 'changed' | 'rejected';
      statement?: string;
      reason: string;
    },
  ) {
    if (
      !['accepted', 'changed', 'rejected'].includes(input.decision) ||
      !input.reason?.trim() ||
      input.reason.length > 1000
    )
      throw new IdentityError(422, 'ASSUMPTION_DECISION_INVALID');
    return this.projects.run(actor, async (c) => {
      await this.projects.load(c, actor, projectId, 'works.write', true);
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,44))', [id]);
      const prior = (
        await c.query<{ statement: string; version: number }>(
          'SELECT statement,version FROM assumption_versions WHERE organization_id=$1 AND project_id=$2 AND assumption_id=$3 ORDER BY version DESC LIMIT 1',
          [actor.organizationId, projectId, id],
        )
      ).rows[0];
      if (!prior) throw new IdentityError(404, 'ASSUMPTION_NOT_FOUND');
      if (prior.version !== input.expectedVersion)
        throw new IdentityError(412, 'ASSUMPTION_VERSION_CONFLICT');
      const text = input.statement ?? prior.statement;
      if (!text.trim() || text.length > 10000) throw new IdentityError(422, 'ASSUMPTION_INVALID');
      await c.query(
        'INSERT INTO assumption_versions(id,organization_id,project_id,assumption_id,version,statement,decision,reason,author_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [
          randomUUID(),
          actor.organizationId,
          projectId,
          id,
          prior.version + 1,
          text,
          input.decision,
          input.reason,
          actor.userId,
        ],
      );
      return { id, version: prior.version + 1 };
    });
  }
}
