import { Works } from '../../works/service.js';
import { Releases } from '../../releases/service.js';
import { EditorialTasks } from '../tasks/service.js';
import { ImpactAnalysis } from '../../adaptations/impact/service.js';
import { AdaptationMappings } from '../../adaptations/mapping/service.js';
import { Adaptations } from '../../adaptations/service.js';
import { RightsFindings } from '../../rights/findings/service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
export const safeCsv = (rows: Record<string, unknown>[]) => {
  const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))].sort(),
    cell = (value: unknown) => {
      let s = typeof value === 'object' ? JSON.stringify(value) : String(value ?? '');
      if (/^[\s]*[=+@-]/u.test(s)) s = "'" + s;
      return '"' + s.replaceAll('"', '""') + '"';
    };
  return (
    '\uFEFF' +
    [
      columns.map(cell).join(','),
      ...rows.map((r) => columns.map((k) => cell(r[k])).join(',')),
    ].join('\r\n')
  );
};
export class Reports {
  readonly works: Works;
  constructor(readonly releases: Releases) {
    this.works = releases.layouts.works;
  }
  async get(actor: Actor, projectId: string, type: string, offset = 0, limit = 50) {
    if (
      !Number.isInteger(offset) ||
      offset < 0 ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100
    )
      throw new IdentityError(422, 'REPORT_PAGE_INVALID');
    return this.works.projects.uow.atomic(
      { organizationId: actor.organizationId, actorId: actor.userId },
      async (c) => {
        await this.works.projects.load(c, actor, projectId, 'works.read');
        let rows: Record<string, unknown>[] = [];
        if (type === 'tasks') {
          rows = (await new EditorialTasks(this.works.projects).list(actor, projectId)).items;
          for (const row of rows)
            if (typeof row.source_revision_id === 'string') {
              const ref = (
                await c.query(
                  'SELECT branch_id FROM work_revisions WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND id=$4',
                  [actor.organizationId, projectId, row.work_id, row.source_revision_id],
                )
              ).rows[0];
              row.source_branch_id = ref?.branch_id ?? null;
            }
        } else if (type === 'releases')
          rows = (await this.releases.list(actor, projectId)).items.map((r) => ({
            id: r.id,
            market: r.market,
            createdAt: r.created_at,
            revoked: !!r.revoke_reason,
            candidateId: r.candidate_id,
            artifactHash: r.manifest.artifactHash,
          }));
        else if (type === 'impact')
          rows = (
            await new ImpactAnalysis(new AdaptationMappings(new Adaptations(this.works))).list(
              actor,
              projectId,
            )
          ).items;
        else if (type === 'rights') {
          const ids = (
            await c.query(
              'SELECT id FROM rights_similarity_findings WHERE organization_id=$1 AND project_id=$2 ORDER BY created_at,id',
              [actor.organizationId, projectId],
            )
          ).rows;
          for (const row of ids) {
            try {
              const f = await new RightsFindings(this.releases.layouts.rights).get(
                actor,
                projectId,
                row.id,
              );
              rows.push({ id: row.id, evidence: f.evidence });
            } catch (e) {
              if (e instanceof IdentityError && [403, 404].includes(e.status)) continue;
              throw e;
            }
          }
        } else if (type === 'continuity') {
          const checks = (
            await c.query(
              'SELECT id,branch_id,input_hash,issues FROM canon_checks WHERE organization_id=$1 AND project_id=$2 ORDER BY id',
              [actor.organizationId, projectId],
            )
          ).rows;
          const allowed = async (value: unknown): Promise<boolean> => {
            if (typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value)) {
              const refs = (
                await c.query<{ work_id: string }>(
                  'SELECT work_id FROM work_nodes WHERE organization_id=$1 AND project_id=$2 AND id=$3 UNION SELECT work_id FROM work_revisions WHERE organization_id=$1 AND project_id=$2 AND id=$3',
                  [actor.organizationId, projectId, value],
                )
              ).rows;
              for (const ref of refs)
                try {
                  await this.works.projects.access.require(
                    c,
                    this.works.projects.principal(actor),
                    'works.read',
                    { organizationId: actor.organizationId, projectId, workId: ref.work_id },
                  );
                } catch (e) {
                  if (e instanceof IdentityError && e.status === 403) return false;
                  throw e;
                }
            }
            if (!value || typeof value !== 'object') return true;
            if (Array.isArray(value)) {
              for (const v of value) if (!(await allowed(v))) return false;
              return true;
            }
            const r = value as Record<string, unknown>;
            for (const key of ['workId', 'work_id'])
              if (typeof r[key] === 'string')
                try {
                  await this.works.projects.access.require(
                    c,
                    this.works.projects.principal(actor),
                    'works.read',
                    { organizationId: actor.organizationId, projectId, workId: r[key] as string },
                  );
                } catch (e) {
                  if (e instanceof IdentityError && e.status === 403) return false;
                  throw e;
                }
            for (const v of Object.values(r)) if (!(await allowed(v))) return false;
            return true;
          };
          for (const row of checks)
            if (await allowed(row.issues))
              rows.push({
                id: row.id,
                branchId: row.branch_id,
                inputHash: row.input_hash,
                issues: row.issues,
              });
        } else if (type === 'imports') {
          const imports = (
            await c.query(
              'SELECT id,title,format,status,original_hash,committed_work_id,committed_branch_id,committed_revision_id FROM import_jobs WHERE organization_id=$1 AND project_id=$2 AND actor_id=$3 ORDER BY id',
              [actor.organizationId, projectId, actor.userId],
            )
          ).rows;
          for (const r of imports) {
            if (r.committed_work_id)
              try {
                await this.works.authorize(c, actor, {
                  organizationId: actor.organizationId,
                  projectId,
                  workId: r.committed_work_id,
                  branchId: r.committed_branch_id,
                });
              } catch (e) {
                if (e instanceof IdentityError && [403, 404].includes(e.status)) continue;
                throw e;
              }
            rows.push({
              id: r.id,
              title: r.title,
              format: r.format,
              status: r.status,
              sourceHash: r.original_hash,
              workId: r.committed_work_id,
              branchId: r.committed_branch_id,
              revisionId: r.committed_revision_id,
            });
          }
        } else if (type === 'audit') {
          await this.works.projects.load(c, actor, projectId, 'audit.read');
          rows = (
            await c.query(
              "SELECT id,action,outcome,created_at FROM audit_events WHERE organization_id=$1 AND target_kind='project' AND target_id=$2 ORDER BY created_at,id",
              [actor.organizationId, projectId],
            )
          ).rows;
        } else if (type === 'costs') {
          await this.works.projects.load(c, actor, projectId, 'projects.manage');
          rows = (
            await c.query(
              'SELECT currency,limit_micros,reserved_micros,spent_micros,version FROM ai_budgets WHERE organization_id=$1 AND project_id=$2',
              [actor.organizationId, projectId],
            )
          ).rows;
        } else throw new IdentityError(422, 'REPORT_TYPE_INVALID');
        return { type, total: rows.length, items: rows.slice(offset, offset + limit) };
      },
    );
  }
  async csv(actor: Actor, projectId: string, type: string, offset = 0, limit = 50) {
    const r = await this.get(actor, projectId, type, offset, limit);
    return { csv: safeCsv(r.items), total: r.total };
  }
}
