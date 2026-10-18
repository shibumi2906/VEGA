import type { PoolClient } from 'pg';
export async function canonVersions(
  c: PoolClient,
  organizationId: string,
  projectId: string,
  branchId: string,
) {
  const args = [organizationId, projectId, branchId];
  return {
    entities: (
      await c.query(
        'SELECT DISTINCT ON (v.entity_id) v.*,e.kind FROM canon_entity_versions v JOIN canon_entities e ON e.id=v.entity_id WHERE v.organization_id=$1 AND v.project_id=$2 AND v.branch_id=$3 ORDER BY v.entity_id,v.version DESC LIMIT 500',
        args,
      )
    ).rows,
    facts: (
      await c.query(
        `SELECT DISTINCT ON (v.fact_id) v.*,sv.entity_id AS subject_entity_id,(SELECT coalesce(jsonb_agg(s ORDER BY s.ordinal),'[]'::jsonb) FROM canon_fact_sources s WHERE s.fact_version_id=v.id) AS sources FROM canon_fact_versions v JOIN canon_entity_versions sv ON sv.id=v.subject_version_id WHERE v.organization_id=$1 AND v.project_id=$2 AND v.branch_id=$3 ORDER BY v.fact_id,v.version DESC LIMIT 1000`,
        args,
      )
    ).rows,
  };
}
