import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  contentHash,
  diffSnapshots,
  refKey,
  traverseDependencies,
  type VersionRef,
  type SnapshotNode,
} from '@vega/domain';
import type { EventEnvelope, RevisionEvent, WorkScope } from '@vega/persistence';
import { AdaptationMappings } from '../mapping/service.js';
import { requireTrustedEvent } from '../../operations/events.js';
import { IdentityError, type Actor } from '../../identity/service.js';
export interface ImpactReport {
  schemaVersion: 1;
  eventId: string;
  source: { scope: WorkScope; revisionId: string; hash: string };
  changedSources: VersionRef[];
  consumers: { ref: VersionRef; depth: number; via: string[] }[];
  mapVersions: { id: string; hash: string }[];
  invalidLinks: unknown[];
}
function ancestorsOfChanges(before: SnapshotNode[], after: SnapshotNode[]) {
  const changed = new Set<string>();
  for (const change of diffSnapshots(before, after)) {
    changed.add(change.nodeId);
    for (const nodes of [before, after]) {
      let n = nodes.find((n) => n.id === change.nodeId);
      const visited = new Set<string>();
      while (n?.parentId && !visited.has(n.parentId)) {
        visited.add(n.parentId);
        changed.add(n.parentId);
        n = nodes.find((x) => x.id === n!.parentId);
      }
    }
  }
  return changed;
}
export class ImpactAnalysis {
  constructor(readonly mappings: AdaptationMappings) {}
  consume(actor: Actor, event: EventEnvelope) {
    if (event.type !== 'works.revision.created')
      return Promise.resolve({ outcome: 'ignored' as const, id: undefined });
    const revisionEvent = event as RevisionEvent,
      works = this.mappings.adaptations.works;
    return works.projects.run(actor, async (c) => {
      await requireTrustedEvent(c, actor, event);
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,90))', [event.id]);
      const prior = (
        await c.query('SELECT id FROM impact_reports WHERE organization_id=$1 AND event_id=$2', [
          actor.organizationId,
          event.id,
        ])
      ).rows[0];
      if (prior) return { outcome: 'duplicate' as const, id: prior.id as string };
      const revision = (
        await c.query(
          'SELECT project_id,work_id,branch_id FROM work_revisions WHERE organization_id=$1 AND id=$2',
          [actor.organizationId, event.aggregate_id],
        )
      ).rows[0];
      if (!revision) throw new IdentityError(404, 'REVISION_NOT_FOUND');
      const projectId = revision.project_id as string,
        scope = {
          organizationId: actor.organizationId,
          projectId,
          workId: revision.work_id as string,
          branchId: revision.branch_id as string,
        };
      await works.projects.load(c, actor, projectId, 'works.read', true);
      await works.authorize(c, actor, scope);
      const source = await works.read(c, scope, event.aggregate_id);
      if (source.hash !== revisionEvent.payload.hash) throw new Error('EVENT_INVALID');
      const graph = await this.mappings.graphIn(c, actor, projectId);
      if (graph.invalidLinks.some((i) => i.code === 'ACCESS_DENIED'))
        throw new IdentityError(403, 'IMPACT_DEPENDENCY_ACCESS_DENIED');
      const lineage = (
        await c.query<{ id: string }>(
          `WITH RECURSIVE lineage(id) AS(SELECT $4::uuid UNION SELECT p.parent_revision_id FROM revision_parents p JOIN lineage l ON p.revision_id=l.id WHERE p.organization_id=$1 AND p.project_id=$2 AND p.work_id=$3) SELECT id FROM lineage LIMIT 10001`,
          [actor.organizationId, projectId, scope.workId, source.id],
        )
      ).rows;
      if (lineage.length > 10000) throw new IdentityError(422, 'IMPACT_LINEAGE_LIMIT');
      const lineageIds = new Set(lineage.map((r) => r.id)),
        changedSources: VersionRef[] = [],
        compared = new Map<string, Set<string>>(),
        unique = new Map(graph.edges.map((e) => [refKey(e.from), e.from]));
      for (const ref of unique.values()) {
        if (
          ref.kind !== 'revision' ||
          ref.workId !== scope.workId ||
          ref.branchId !== scope.branchId ||
          ref.revisionId === source.id ||
          !lineageIds.has(ref.revisionId)
        )
          continue;
        let changed = compared.get(ref.revisionId);
        if (!changed) {
          const before = await works.read(c, scope, ref.revisionId);
          changed = ancestorsOfChanges(before.nodes, source.nodes);
          compared.set(ref.revisionId, changed);
        }
        if (changed.has(ref.nodeId)) changedSources.push(ref);
      }
      const traversal = traverseDependencies(graph.edges, changedSources),
        id = randomUUID();
      const report: ImpactReport = {
        schemaVersion: 1,
        eventId: event.id,
        source: { scope, revisionId: source.id, hash: source.hash },
        changedSources,
        consumers: traversal.consumers,
        mapVersions: graph.maps.map((m) => ({ id: m.id, hash: m.canonical_hash })),
        invalidLinks: graph.invalidLinks,
      };
      await c.query(
        'INSERT INTO impact_reports(id,organization_id,project_id,event_id,source_work_id,source_revision_id,report,canonical_hash) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          id,
          actor.organizationId,
          projectId,
          event.id,
          scope.workId,
          source.id,
          JSON.stringify(report),
          contentHash(canonicalJson(report)),
        ],
      );
      for (const consumer of report.consumers)
        await c.query(
          'INSERT INTO impact_stale_markers(organization_id,project_id,report_id,ref_hash,consumer,depth) VALUES($1,$2,$3,$4,$5,$6)',
          [
            actor.organizationId,
            projectId,
            id,
            contentHash(refKey(consumer.ref)),
            JSON.stringify(consumer.ref),
            consumer.depth,
          ],
        );
      await c.query(
        "INSERT INTO inbox_receipts(consumer,organization_id,event_id) VALUES('adaptation-impact',$1,$2)",
        [actor.organizationId, event.id],
      );
      return { outcome: 'applied' as const, id };
    });
  }
  get(actor: Actor, projectId: string, id: string) {
    return this.mappings.adaptations.works.projects.run(actor, async (c) => {
      await this.mappings.adaptations.works.projects.load(c, actor, projectId, 'works.read');
      const row = (
        await c.query<{ report: ImpactReport; canonical_hash: string }>(
          'SELECT report,canonical_hash FROM impact_reports WHERE organization_id=$1 AND project_id=$2 AND id=$3',
          [actor.organizationId, projectId, id],
        )
      ).rows[0];
      if (!row) throw new IdentityError(404, 'IMPACT_REPORT_NOT_FOUND');
      await this.mappings.adaptations.works.authorize(c, actor, row.report.source.scope);
      for (const ref of [...row.report.changedSources, ...row.report.consumers.map((c) => c.ref)])
        await this.mappings.adaptations.authorizeRef(c, actor, projectId, ref);
      return { id, hash: row.canonical_hash, ...row.report };
    });
  }
  list(actor: Actor, projectId: string) {
    return this.mappings.adaptations.works.projects.run(actor, async (c) => {
      await this.mappings.adaptations.works.projects.load(c, actor, projectId, 'works.read');
      const ids = (
          await c.query(
            'SELECT id FROM impact_reports WHERE organization_id=$1 AND project_id=$2 ORDER BY created_at DESC,id LIMIT 50',
            [actor.organizationId, projectId],
          )
        ).rows,
        items = [];
      // Apply the same content authorization as a single report; a private consumer must not leak via listing.
      for (const row of ids) {
        const report = (
          await c.query<{ report: ImpactReport }>('SELECT report FROM impact_reports WHERE id=$1', [
            row.id,
          ])
        ).rows[0]!.report;
        try {
          await this.mappings.adaptations.works.authorize(c, actor, report.source.scope);
          for (const ref of [...report.changedSources, ...report.consumers.map((c) => c.ref)])
            await this.mappings.adaptations.authorizeRef(c, actor, projectId, ref);
          items.push({
            id: row.id,
            revisionId: report.source.revisionId,
            consumers: report.consumers.length,
          });
        } catch (e) {
          if (!(e instanceof IdentityError) || e.status !== 403) throw e;
        }
      }
      return { items };
    });
  }
}
