import { canonicalJson, contentHash, continuityIssues, type ContinuityFact } from '@vega/domain';
import type { PoolClient, WorkScope } from '@vega/persistence';
import { CanonSnapshots } from '../canon/snapshots.js';
import { Works } from './service.js';
import { IdentityError, type Actor } from '../identity/service.js';
export interface ApprovalSelection {
  canonId: string;
  revisions: { scope: WorkScope; revisionId: string; hash: string; version: number }[];
}
export class ApproveBundle {
  constructor(
    readonly works: Works,
    readonly canon: CanonSnapshots,
  ) {}
  options(actor: Actor, projectId: string) {
    return this.works.projects.run(actor, async (c) => {
      await this.works.projects.requireApprover(c, actor, projectId);
      const revisions = [];
      const rows = (
        await c.query(
          "SELECT w.id,w.version,w.title,b.id AS branch_id,r.id AS revision_id,r.canonical_hash FROM works w JOIN work_branches b ON b.work_id=w.id JOIN work_revisions r ON r.id=b.head_revision_id WHERE w.organization_id=$1 AND w.project_id=$2 AND w.state='editing' ORDER BY w.id LIMIT 100",
          [actor.organizationId, projectId],
        )
      ).rows;
      for (const r of rows) {
        const scope = {
          organizationId: actor.organizationId,
          projectId,
          workId: r.id,
          branchId: r.branch_id,
        };
        try {
          await this.works.authorize(c, actor, scope);
          revisions.push({
            scope,
            revisionId: r.revision_id,
            hash: r.canonical_hash,
            version: r.version,
            title: r.title,
          });
        } catch (e) {
          if (!(e instanceof IdentityError) || e.status !== 403) throw e;
        }
      }
      const canon = (
        await c.query(
          'SELECT id,canonical_hash AS hash FROM canon_snapshots WHERE organization_id=$1 AND project_id=$2 ORDER BY created_at DESC LIMIT 50',
          [actor.organizationId, projectId],
        )
      ).rows;
      return { revisions, canon };
    });
  }
  async inspect(c: PoolClient, actor: Actor, projectId: string, input: ApprovalSelection) {
    if (
      !input.revisions.length ||
      input.revisions.length > 100 ||
      new Set(input.revisions.map((r) => r.scope.workId)).size !== input.revisions.length
    )
      throw new IdentityError(422, 'APPROVAL_SELECTION_INVALID');
    await this.works.projects.requireApprover(c, actor, projectId);
    const project = await this.works.projects.load(c, actor, projectId, 'works.approve', true);
    const snapshot = (
      await c.query(
        'SELECT * FROM canon_snapshots WHERE organization_id=$1 AND project_id=$2 AND id=$3',
        [actor.organizationId, projectId, input.canonId],
      )
    ).rows[0];
    if (!snapshot) throw new IdentityError(404, 'CANON_SNAPSHOT_NOT_FOUND');
    const manifest = await this.canon.manifest(c, actor, projectId, snapshot.branch_id);
    if (contentHash(canonicalJson(manifest)) !== snapshot.canonical_hash)
      throw new IdentityError(412, 'CANON_MANIFEST_STALE');
    const checks = continuityIssues(
      manifest.facts as ContinuityFact[],
      manifest.events,
      manifest.knowledge,
    );
    const costs = [];
    for (const item of [...input.revisions].sort((a, b) =>
      a.scope.workId.localeCompare(b.scope.workId),
    )) {
      if (item.scope.projectId !== projectId)
        throw new IdentityError(422, 'APPROVAL_SCOPE_INVALID');
      await this.works.authorize(c, actor, item.scope);
      const work = await this.works.lockWork(c, item.scope);
      const head = (
        await c.query('SELECT head_revision_id FROM work_branches WHERE id=$1 FOR UPDATE', [
          item.scope.branchId,
        ])
      ).rows[0];
      const revision = await this.works.read(c, item.scope, item.revisionId);
      if (
        work.version !== item.version ||
        work.state !== 'editing' ||
        head.head_revision_id !== item.revisionId ||
        revision.hash !== item.hash
      )
        throw new IdentityError(412, 'APPROVAL_REVISION_STALE');
      const money = (
        await c.query(
          'SELECT r.state,r.amount_micros,r.actual_micros FROM ai_tasks t JOIN ai_reservations r ON r.id=t.reservation_id WHERE t.organization_id=$1 AND t.project_id=$2 AND t.accepted_revision_id=$3',
          [actor.organizationId, projectId, item.revisionId],
        )
      ).rows;
      costs.push({ revisionId: item.revisionId, money });
    }
    const review = {
      projectVersion: project.version,
      approver: project.approver_membership_id,
      selection: input,
      manifest,
      checks,
      costs,
    };
    return { ...review, token: contentHash(canonicalJson(review)) };
  }
  preview(actor: Actor, projectId: string, input: ApprovalSelection) {
    return this.works.projects.run(actor, (c) => this.inspect(c, actor, projectId, input));
  }
  approve(
    actor: Actor,
    projectId: string,
    input: ApprovalSelection,
    token: string,
    reason: string,
  ) {
    return this.works.projects.run(actor, async (c) => {
      const review = await this.inspect(c, actor, projectId, input);
      if (review.token !== token) throw new IdentityError(412, 'APPROVAL_REVIEW_STALE');
      await this.canon.approveIn(
        c,
        actor,
        projectId,
        input.canonId,
        contentHash(canonicalJson(review.manifest)),
        reason,
      );
      for (const item of input.revisions) {
        await c.query(
          "UPDATE works SET state='approved',version=version+1,approved_revision_id=$4,approved_hash=$5 WHERE organization_id=$1 AND project_id=$2 AND id=$3",
          [actor.organizationId, projectId, item.scope.workId, item.revisionId, item.hash],
        );
        await c.query(
          "INSERT INTO work_decisions(id,organization_id,project_id,work_id,version,from_state,to_state,revision_id,revision_hash,actor_id,reason) VALUES(gen_random_uuid(),$1,$2,$3,$4,'editing','approved',$5,$6,$7,$8)",
          [
            actor.organizationId,
            projectId,
            item.scope.workId,
            item.version + 1,
            item.revisionId,
            item.hash,
            actor.userId,
            reason,
          ],
        );
      }
      return {
        approved: true,
        revisions: input.revisions.map((r) => r.revisionId),
        canonId: input.canonId,
      };
    });
  }
}
