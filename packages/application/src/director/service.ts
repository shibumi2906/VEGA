import { randomUUID } from 'node:crypto';
import { directorTiming, validateDirector, type DirectorDocument } from '@vega/domain';
import { directorHead, insertDirector, type WorkScope, type PoolClient } from '@vega/persistence';
import { Works } from '../works/service.js';
import { IdentityError, type Actor } from '../identity/service.js';
export class Director {
  constructor(readonly works: Works) {}
  async validate(c: PoolClient, actor: Actor, scope: WorkScope, d: DirectorDocument) {
    if (Object.entries(scope).some(([k, v]) => d.source[k as keyof WorkScope] !== v))
      throw new IdentityError(422, 'DIRECTOR_SCOPE_INVALID');
    const origin = (
      await c.query(
        'SELECT branch_id FROM work_revisions WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND id=$4',
        [actor.organizationId, scope.projectId, scope.workId, d.source.revisionId],
      )
    ).rows[0];
    if (origin && origin.branch_id !== scope.branchId)
      throw new IdentityError(422, 'DIRECTOR_SOURCE_BRANCH_INVALID');
    const source = await this.works.read(c, scope, d.source.revisionId);
    if (source.hash !== d.source.hash)
      throw new IdentityError(412, 'DIRECTOR_SOURCE_HASH_CONFLICT');
    try {
      validateDirector(d, source.nodes);
      directorTiming(d);
    } catch (e) {
      throw new IdentityError(422, e instanceof Error ? e.message : 'DIRECTOR_INVALID');
    }
    for (const cue of d.scenes.flatMap((s) => s.shots.flatMap((s) => s.sound))) {
      if (
        cue.assetVersionId &&
        !(
          await c.query(
            'SELECT 1 FROM asset_versions WHERE organization_id=$1 AND project_id=$2 AND id=$3',
            [actor.organizationId, scope.projectId, cue.assetVersionId],
          )
        ).rowCount
      )
        throw new IdentityError(422, 'DIRECTOR_ASSET_SCOPE_INVALID');
    }
  }
  get(
    actor: Actor,
    scope: WorkScope,
  ): Promise<NonNullable<Awaited<ReturnType<typeof directorHead>>>>;
  get(
    actor: Actor,
    scope: WorkScope,
    id: string,
  ): Promise<{ document: DirectorDocument; canonical_hash: string }>;
  get(
    actor: Actor,
    scope: WorkScope,
    id?: string,
  ): Promise<{ document: DirectorDocument; canonical_hash: string }>;
  get(actor: Actor, scope: WorkScope, id?: string) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.authorize(c, actor, scope);
      if (!id) {
        const h = await directorHead(c, scope);
        if (!h) throw new IdentityError(404, 'DIRECTOR_NOT_FOUND');
        return h;
      }
      const d = (
        await c.query(
          'SELECT document,canonical_hash FROM director_documents WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4 AND id=$5',
          [actor.organizationId, scope.projectId, scope.workId, scope.branchId, id],
        )
      ).rows[0];
      if (!d) throw new IdentityError(404, 'DIRECTOR_NOT_FOUND');
      return d as { document: DirectorDocument; canonical_hash: string };
    });
  }
  save(actor: Actor, scope: WorkScope, input: DirectorDocument, expectedVersion: number) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.projects.load(c, actor, scope.projectId, 'works.write', true);
      await this.works.authorize(c, actor, scope, true);
      const head = await directorHead(c, scope);
      if ((head?.version ?? 0) !== expectedVersion)
        throw new IdentityError(412, 'DIRECTOR_VERSION_CONFLICT');
      const d = { ...input, revisionId: randomUUID() };
      await this.validate(c, actor, scope, d);
      const row = await insertDirector(c, d);
      await c.query(
        "INSERT INTO director_heads(organization_id,project_id,work_id,branch_id,document_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(organization_id,project_id,work_id,branch_id) DO UPDATE SET document_id=$5,version=director_heads.version+1,state='working'",
        [actor.organizationId, scope.projectId, scope.workId, scope.branchId, row.id],
      );
      return { ...row, version: expectedVersion + 1, document: d };
    });
  }
  approve(actor: Actor, scope: WorkScope, id: string, version: number) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.projects.requireApprover(c, actor, scope.projectId);
      await this.works.authorize(c, actor, scope);
      const head = await directorHead(c, scope);
      if (!head || head.document_id !== id || head.version !== version)
        throw new IdentityError(412, 'DIRECTOR_VERSION_CONFLICT');
      await c.query(
        "UPDATE director_heads SET state='approved',approved_id=document_id,version=version+1 WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4",
        [actor.organizationId, scope.projectId, scope.workId, scope.branchId],
      );
      return { id, version: version + 1 };
    });
  }
}
