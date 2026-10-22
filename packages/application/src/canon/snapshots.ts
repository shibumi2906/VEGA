import { randomUUID } from 'node:crypto';
import { canonicalJson, contentHash, continuityIssues, type ContinuityFact } from '@vega/domain';
import type { PoolClient } from '@vega/persistence';
import { Continuity } from './continuity.js';
import { IdentityError, type Actor } from '../identity/service.js';
export class CanonSnapshots {
  constructor(readonly continuity: Continuity) {}
  async manifest(c: PoolClient, actor: Actor, projectId: string, branchId: string) {
    const data = await this.continuity.read(c, actor, projectId, branchId);
    const counts = (
      await c.query<{ entities: number; facts: number; events: number; knowledge: number }>(
        'SELECT (SELECT count(DISTINCT entity_id)::int FROM canon_entity_versions WHERE branch_id=$1) AS entities,(SELECT count(*)::int FROM canon_facts WHERE branch_id=$1) AS facts,(SELECT count(*)::int FROM canon_events WHERE branch_id=$1) AS events,(SELECT count(*)::int FROM canon_knowledge WHERE branch_id=$1) AS knowledge',
        [branchId],
      )
    ).rows[0]!;
    if (
      counts.entities > 500 ||
      counts.facts > 1000 ||
      counts.events > 1000 ||
      counts.knowledge > 1000
    )
      throw new IdentityError(422, 'CANON_SNAPSHOT_LIMIT');
    const assumptions = (
      await c.query(
        'SELECT a.id,a.significant,a.origin,v.id AS version_id,v.version,v.decision,v.statement FROM assumptions a JOIN LATERAL (SELECT id,version,decision,statement FROM assumption_versions WHERE assumption_id=a.id ORDER BY version DESC LIMIT 1) v ON true WHERE a.organization_id=$1 AND a.project_id=$2 ORDER BY a.id',
        [actor.organizationId, projectId],
      )
    ).rows;
    return { schemaVersion: 1, branchId, ...data, assumptions };
  }
  async create(actor: Actor, projectId: string, branchId: string) {
    return this.continuity.canon.projects.run(actor, async (c) => {
      await this.continuity.canon.projects.load(c, actor, projectId, 'works.read', true);
      const manifest = await this.manifest(c, actor, projectId, branchId);
      const id = randomUUID(),
        bytes = canonicalJson(manifest);
      await c.query(
        'INSERT INTO canon_snapshots(id,organization_id,project_id,branch_id,manifest,canonical_bytes) VALUES($1,$2,$3,$4,$5,$6)',
        [
          id,
          actor.organizationId,
          projectId,
          branchId,
          JSON.stringify(manifest),
          Buffer.from(bytes),
        ],
      );
      return { id, hash: contentHash(bytes), kind: 'proposed' };
    });
  }
  async list(actor: Actor, projectId: string, branchId: string) {
    return this.continuity.canon.projects.run(actor, async (c) => {
      await this.continuity.canon.projects.load(c, actor, projectId, 'works.read');
      return {
        items: (
          await c.query(
            `SELECT s.id,s.canonical_hash AS hash,s.manifest,CASE WHEN a.snapshot_id IS NULL THEN 'proposed' ELSE 'approved' END AS kind,a.approved_by FROM canon_snapshots s LEFT JOIN canon_approvals a ON a.snapshot_id=s.id WHERE s.organization_id=$1 AND s.project_id=$2 AND s.branch_id=$3 ORDER BY s.created_at DESC,s.id LIMIT 50`,
            [actor.organizationId, projectId, branchId],
          )
        ).rows.map((r) => {
          if (r.kind === 'proposed') delete r.approved_by;
          return r;
        }),
      };
    });
  }
  async approve(actor: Actor, projectId: string, id: string, hash: string, reason: string) {
    if (!reason.trim() || reason.length > 1000) throw new IdentityError(422, 'REASON_REQUIRED');
    return this.continuity.canon.projects.run(actor, (c) =>
      this.approveIn(c, actor, projectId, id, hash, reason),
    );
  }
  async approveIn(
    c: PoolClient,
    actor: Actor,
    projectId: string,
    id: string,
    hash: string,
    reason: string,
  ) {
    if (!reason.trim() || reason.length > 1000) throw new IdentityError(422, 'REASON_REQUIRED');
    await this.continuity.canon.projects.requireApprover(c, actor, projectId);
    const snapshot = (
      await c.query<{
        canonical_hash: string;
        branch_id: string;
        manifest: Record<string, unknown>;
      }>('SELECT * FROM canon_snapshots WHERE organization_id=$1 AND project_id=$2 AND id=$3', [
        actor.organizationId,
        projectId,
        id,
      ])
    ).rows[0];
    if (!snapshot) throw new IdentityError(404, 'CANON_SNAPSHOT_NOT_FOUND');
    if (snapshot.canonical_hash !== hash) throw new IdentityError(412, 'CANON_HASH_CONFLICT');
    const prior = (
      await c.query<{ approved_by: string }>(
        'SELECT approved_by FROM canon_approvals WHERE snapshot_id=$1',
        [id],
      )
    ).rows[0];
    if (prior) {
      if (prior.approved_by !== actor.userId)
        throw new IdentityError(403, 'CANON_ALREADY_APPROVED_BY_OTHER');
      return { id, kind: 'approved', hash };
    }
    const current = await this.manifest(c, actor, projectId, snapshot.branch_id);
    if (contentHash(canonicalJson(current)) !== hash)
      throw new IdentityError(412, 'CANON_MANIFEST_STALE');
    if (
      current.assumptions.some(
        (a) => a.significant && !['accepted', 'rejected'].includes(a.decision),
      )
    )
      throw new IdentityError(409, 'SIGNIFICANT_ASSUMPTIONS_UNRESOLVED');
    const checkedIssues = continuityIssues(
      current.facts as ContinuityFact[],
      current.events,
      current.knowledge,
    );
    if (checkedIssues.length >= 200 || checkedIssues.some((x) => x.severity === 'error'))
      throw new IdentityError(409, 'CANON_CONFLICTS_UNRESOLVED');
    await c.query(
      'INSERT INTO canon_approvals(organization_id,project_id,snapshot_id,approved_by,reason,canonical_hash) VALUES($1,$2,$3,$4,$5,$6)',
      [actor.organizationId, projectId, id, actor.userId, reason, hash],
    );
    return { id, kind: 'approved', hash };
  }
}
