import type { PoolClient } from 'pg';
import type { WorkScope } from '../works/index.js';
import { canonicalJson, contentHash, type DirectorDocument } from '@vega/domain';
export async function insertDirector(c: PoolClient, d: DirectorDocument) {
  const s = d.source;
  const hash = contentHash(canonicalJson(d));
  await c.query(
    'INSERT INTO director_documents(id,organization_id,project_id,work_id,branch_id,source_revision_id,document,canonical_hash) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
    [
      d.revisionId,
      s.organizationId,
      s.projectId,
      s.workId,
      s.branchId,
      s.revisionId,
      JSON.stringify(d),
      hash,
    ],
  );
  return { id: d.revisionId, hash };
}
export async function directorHead(c: PoolClient, s: WorkScope) {
  return (
    await c.query(
      'SELECT h.*,d.document,d.canonical_hash FROM director_heads h JOIN director_documents d ON d.id=h.document_id WHERE h.organization_id=$1 AND h.project_id=$2 AND h.work_id=$3 AND h.branch_id=$4 FOR UPDATE OF h',
      [s.organizationId, s.projectId, s.workId, s.branchId],
    )
  ).rows[0] as
    | {
        document_id: string;
        version: number;
        state: string;
        approved_id: string | null;
        document: DirectorDocument;
        canonical_hash: string;
      }
    | undefined;
}
