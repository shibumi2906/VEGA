import type { PoolClient } from 'pg';
import type { MappingEntry } from '@vega/domain';
export interface MappingVersion {
  id: string;
  adaptation_id: string;
  profile_id: string;
  version: number;
  entries: MappingEntry[];
  canonical_hash: string;
}
export async function latestMappings(c: PoolClient, organizationId: string, projectId: string) {
  const rows = (
    await c.query<MappingVersion>(
      'SELECT DISTINCT ON(adaptation_id) * FROM adaptation_mappings WHERE organization_id=$1 AND project_id=$2 ORDER BY adaptation_id,version DESC LIMIT 501',
      [organizationId, projectId],
    )
  ).rows;
  if (rows.length > 500) throw new Error('DEPENDENCY_GRAPH_LIMIT');
  return rows;
}
