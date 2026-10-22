import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  contentHash,
  validateProfile,
  validateRef,
  mandateIssues,
  type VersionRef,
  type FormatProfile,
  type CreativeMandate,
} from '@vega/domain';
import type { PoolClient } from '@vega/persistence';
import { Works } from '../works/service.js';
import { Jobs } from '../operations/jobs/service.js';
import { Director } from '../director/service.js';
import { IdentityError, type Actor } from '../identity/service.js';
export class Adaptations {
  constructor(readonly works: Works) {}
  async authorizeRef(c: PoolClient, actor: Actor, projectId: string, ref: VersionRef) {
    try {
      validateRef(ref);
    } catch {
      throw new IdentityError(422, 'ADAPTATION_EXACT_REF_REQUIRED');
    }
    if (ref.projectId !== projectId) throw new IdentityError(422, 'ADAPTATION_REF_PROJECT_INVALID');
    if (ref.kind === 'revision') {
      const scope = { organizationId: actor.organizationId, ...ref };
      await this.works.authorize(c, actor, scope);
      const row = (
        await c.query(
          'SELECT branch_id FROM work_revisions WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND id=$4',
          [actor.organizationId, projectId, ref.workId, ref.revisionId],
        )
      ).rows[0];
      if (row?.branch_id !== ref.branchId)
        throw new IdentityError(422, 'ADAPTATION_REF_BRANCH_INVALID');
      const revision = await this.works.read(c, scope, ref.revisionId);
      if (!revision.nodes.some((n) => n.id === ref.nodeId))
        throw new IdentityError(422, 'ADAPTATION_FRAGMENT_INVALID');
      return;
    }
    if (ref.kind === 'director') {
      const scope = { organizationId: actor.organizationId, ...ref };
      await this.works.authorize(c, actor, scope);
      const row = (
        await c.query(
          'SELECT document FROM director_documents WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 AND id=$5',
          [actor.organizationId, projectId, ref.workId, ref.branchId, ref.revisionId],
        )
      ).rows[0];
      if (!row) throw new IdentityError(422, 'ADAPTATION_DIRECTOR_REF_INVALID');
      const d = row.document as Awaited<ReturnType<Director['get']>>['document'];
      if (
        !d.scenes.some(
          (s) =>
            s.id === ref.fragmentId ||
            s.shots.some((shot) => shot.id === ref.fragmentId) ||
            s.gags.some((g) => g.id === ref.fragmentId),
        )
      )
        throw new IdentityError(422, 'ADAPTATION_FRAGMENT_INVALID');
      return;
    }
    await this.works.projects.load(c, actor, projectId, 'works.read');
    if (ref.kind === 'ai_job') {
      const job = await new Jobs(this.works.projects).load(c, actor, ref.jobId);
      if (job.project_id !== projectId || !['ai.generate', 'director.generate'].includes(job.kind))
        throw new IdentityError(422, 'ADAPTATION_AI_REF_INVALID');
      return;
    }
    const row = await c.query(
      'SELECT 1 FROM canon_entity_versions WHERE organization_id=$1 AND project_id=$2 AND id=$3 UNION ALL SELECT 1 FROM canon_fact_versions WHERE organization_id=$1 AND project_id=$2 AND id=$3 UNION ALL SELECT 1 FROM canon_event_versions WHERE organization_id=$1 AND project_id=$2 AND id=$3',
      [actor.organizationId, projectId, ref.versionId],
    );
    if (!row.rowCount) throw new IdentityError(422, 'ADAPTATION_CANON_REF_INVALID');
  }
  create(
    actor: Actor,
    projectId: string,
    input: {
      profile: FormatProfile;
      mandate: CreativeMandate;
      adaptationId?: string;
      expectedVersion?: number;
    },
  ) {
    try {
      validateProfile(input.profile, input.mandate);
    } catch (e) {
      throw new IdentityError(422, e instanceof Error ? e.message : 'ADAPTATION_PROFILE_INVALID');
    }
    return this.works.projects.run(actor, async (c) => {
      await this.works.projects.load(c, actor, projectId, 'works.write', true);
      for (const ref of input.mandate.sources) await this.authorizeRef(c, actor, projectId, ref);
      const adaptationId = input.adaptationId ?? randomUUID();
      const previous = Number(
        (
          await c.query(
            'SELECT coalesce(max(version),0) n FROM adaptation_profiles WHERE organization_id=$1 AND project_id=$2 AND adaptation_id=$3',
            [actor.organizationId, projectId, adaptationId],
          )
        ).rows[0].n,
      );
      if ((input.expectedVersion ?? 0) !== previous)
        throw new IdentityError(412, 'ADAPTATION_PROFILE_VERSION_CONFLICT');
      if (input.adaptationId && previous === 0)
        throw new IdentityError(404, 'ADAPTATION_NOT_FOUND');
      const id = randomUUID(),
        hash = contentHash(canonicalJson({ profile: input.profile, mandate: input.mandate }));
      await c.query(
        'INSERT INTO adaptation_profiles(id,organization_id,project_id,adaptation_id,version,profile,mandate,canonical_hash) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          id,
          actor.organizationId,
          projectId,
          adaptationId,
          previous + 1,
          JSON.stringify(input.profile),
          JSON.stringify(input.mandate),
          hash,
        ],
      );
      return { id, adaptationId, version: previous + 1, hash };
    });
  }
  async load(c: PoolClient, actor: Actor, projectId: string, id: string) {
    await this.works.projects.load(c, actor, projectId, 'works.read');
    const row = (
      await c.query<{
        id: string;
        adaptation_id: string;
        version: number;
        profile: FormatProfile;
        mandate: CreativeMandate;
        canonical_hash: string;
      }>('SELECT * FROM adaptation_profiles WHERE organization_id=$1 AND project_id=$2 AND id=$3', [
        actor.organizationId,
        projectId,
        id,
      ])
    ).rows[0];
    if (!row) throw new IdentityError(404, 'ADAPTATION_PROFILE_NOT_FOUND');
    for (const ref of row.mandate.sources) await this.authorizeRef(c, actor, projectId, ref);
    return row;
  }
  get(actor: Actor, projectId: string, id: string) {
    return this.works.projects.run(actor, (c) => this.load(c, actor, projectId, id));
  }
  check(
    actor: Actor,
    projectId: string,
    id: string,
    proposal: Parameters<typeof mandateIssues>[1],
  ) {
    return this.works.projects.run(actor, async (c) => {
      const row = await this.load(c, actor, projectId, id);
      return { profileId: id, issues: mandateIssues(row.mandate, proposal), canonChanged: false };
    });
  }
}
