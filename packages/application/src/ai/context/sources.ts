import { canonicalJson, contentHash, type SnapshotNode } from '@vega/domain';
import type { PoolClient, WorkScope } from '@vega/persistence';
import { Works } from '../../works/service.js';
import type { ContextSource } from './manifest.js';
export async function loadAiSources(
  c: PoolClient,
  works: Works,
  scope: WorkScope,
  revisionId: string,
) {
  const revision = await works.read(c, scope, revisionId);
  const sources: ContextSource[] = [
    {
      id: scope.branchId,
      kind: 'revision',
      version: revisionId,
      hash: revision.hash,
      text: canonicalJson(revision.nodes),
      dataClass: 'internal',
      state: 'active',
    },
  ];
  const planId = revision.nodes.find((n) => n.kind === 'root')?.data.planId;
  if (typeof planId === 'string') {
    const plan = (
      await c.query(
        'SELECT id,canonical_hash,document FROM ai_story_plans WHERE organization_id=$1 AND project_id=$2 AND id=$3',
        [scope.organizationId, scope.projectId, planId],
      )
    ).rows[0];
    if (!plan) throw new Error('AI_PLAN_NOT_FOUND');
    sources.push({
      id: plan.id,
      kind: 'plan',
      version: plan.id,
      hash: plan.canonical_hash,
      text: canonicalJson(plan.document),
      dataClass: 'internal',
      state: 'active',
    });
  }
  const doc = (
    await c.query<{ id: string; epoch: string; version: number; nodes: SnapshotNode[] }>(
      'SELECT id,epoch,version,nodes FROM working_documents WHERE organization_id=$1 AND project_id=$2 AND work_id=$3 AND branch_id=$4',
      [scope.organizationId, scope.projectId, scope.workId, scope.branchId],
    )
  ).rows[0];
  if (doc)
    sources.push({
      id: doc.id,
      kind: 'revision',
      version: doc.epoch + ':' + doc.version,
      hash: contentHash(canonicalJson(doc.nodes)),
      text: canonicalJson(doc.nodes),
      dataClass: 'internal',
      state: 'active',
    });
  const seed = (
    await c.query(
      'SELECT id,version,data FROM project_seeds WHERE organization_id=$1 AND project_id=$2 ORDER BY version DESC LIMIT 1',
      [scope.organizationId, scope.projectId],
    )
  ).rows[0];
  if (seed)
    sources.push({
      id: seed.id,
      kind: 'seed',
      version: String(seed.version),
      hash: contentHash(canonicalJson(seed.data)),
      text: canonicalJson(seed.data),
      dataClass: 'internal',
      state: 'active',
    });
  const assumptions = (
    await c.query(
      'SELECT DISTINCT ON (a.id) a.id,v.id AS version,v.statement,v.decision FROM assumptions a JOIN assumption_versions v ON v.assumption_id=a.id WHERE a.organization_id=$1 AND a.project_id=$2 ORDER BY a.id,v.version DESC',
      [scope.organizationId, scope.projectId],
    )
  ).rows;
  for (const a of assumptions)
    sources.push({
      id: a.id,
      kind: 'canon',
      version: a.version,
      hash: contentHash(a.statement),
      text: a.statement,
      dataClass: 'internal',
      state: a.decision === 'rejected' ? 'rejected' : 'active',
    });
  const facts = (
    await c.query(
      'SELECT DISTINCT ON (fact_id) fact_id,id,value,predicate FROM canon_fact_versions WHERE organization_id=$1 AND project_id=$2 ORDER BY fact_id,version DESC',
      [scope.organizationId, scope.projectId],
    )
  ).rows;
  for (const f of facts) {
    const text = canonicalJson({ predicate: f.predicate, value: f.value });
    sources.push({
      id: f.fact_id,
      kind: 'canon',
      version: f.id,
      hash: contentHash(text),
      text,
      dataClass: 'internal',
      state: 'active',
    });
  }
  const rejected = (
    await c.query(
      "SELECT job_id FROM ai_tasks WHERE organization_id=$1 AND project_id=$2 AND decision='rejected'",
      [scope.organizationId, scope.projectId],
    )
  ).rows;
  for (const r of rejected)
    sources.push({
      id: r.job_id,
      kind: 'canon',
      version: 'rejected',
      hash: contentHash(''),
      text: '',
      dataClass: 'internal',
      state: 'rejected',
    });
  return { revision, nodes: doc?.nodes ?? revision.nodes, sources };
}
