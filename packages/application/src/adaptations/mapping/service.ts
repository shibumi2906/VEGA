import { randomUUID } from 'node:crypto';
import {
  canonicalJson,
  contentHash,
  dependencyTypes,
  dependencyEdges,
  traverseDependencies,
  refKey,
  type MappingEntry,
  type VersionRef,
  type SnapshotNode,
} from '@vega/domain';
import { latestMappings, type PoolClient, type MappingVersion } from '@vega/persistence';
import { Adaptations } from '../service.js';
import { IdentityError, type Actor } from '../../identity/service.js';
export class AdaptationMappings {
  constructor(readonly adaptations: Adaptations) {}
  forRevision(
    actor: Actor,
    projectId: string,
    profileId: string,
    scope: { workId: string; branchId: string },
    revisionId: string,
    nodes: SnapshotNode[],
    jobId?: string,
  ) {
    return this.adaptations.works.projects.run(actor, async (c) => {
      const profile = await this.adaptations.load(c, actor, projectId, profileId);
      const previous = (
        await c.query<{ version: number; entries: MappingEntry[] }>(
          'SELECT version,entries FROM adaptation_mappings WHERE organization_id=$1 AND project_id=$2 AND adaptation_id=$3 ORDER BY version DESC LIMIT 1',
          [actor.organizationId, projectId, profile.adaptation_id],
        )
      ).rows[0];
      const entries: MappingEntry[] = nodes
        .filter((n) => n.data.source || n.data.sources)
        .map((n) => ({
          id: randomUUID(),
          type: 'adapts',
          description: 'Exact adaptation revision provenance',
          sources: [
            ...(n.data.source ? [n.data.source as VersionRef] : (n.data.sources as VersionRef[])),
            ...(jobId ? [{ kind: 'ai_job' as const, projectId, jobId }] : []),
          ],
          consumers: [
            {
              kind: 'revision',
              projectId,
              workId: scope.workId,
              branchId: scope.branchId,
              revisionId,
              nodeId: n.id,
            },
          ],
        }));
      if (!entries.length) return null;
      const preserved = (previous?.entries ?? [])
        .map((e) =>
          e.description === 'Exact adaptation revision provenance'
            ? {
                ...e,
                consumers: e.consumers.filter(
                  (r) => r.kind !== 'revision' || r.workId !== scope.workId,
                ),
              }
            : e,
        )
        .filter((e) => e.consumers.length);
      return this.save(
        actor,
        projectId,
        profileId,
        [...preserved, ...entries],
        previous?.version ?? 0,
      );
    });
  }
  save(
    actor: Actor,
    projectId: string,
    profileId: string,
    entries: MappingEntry[],
    expectedVersion: number,
  ) {
    return this.adaptations.works.projects.run(actor, async (c) => {
      await this.adaptations.works.projects.load(c, actor, projectId, 'works.write', true);
      const profile = await this.adaptations.load(c, actor, projectId, profileId);
      if (
        !Array.isArray(entries) ||
        !entries.length ||
        entries.length > 100 ||
        new Set(entries.map((e) => e.id)).size !== entries.length
      )
        throw new IdentityError(422, 'MAPPING_INVALID');
      let links = 0;
      for (const e of entries) {
        if (
          Object.keys(e).sort().join('|') !==
            ['id', 'type', 'description', 'sources', 'consumers'].sort().join('|') ||
          !/^[a-f0-9-]{36}$/i.test(e.id) ||
          !dependencyTypes.includes(e.type) ||
          typeof e.description !== 'string' ||
          !e.description.trim() ||
          e.description.length > 10000 ||
          !Array.isArray(e.sources) ||
          !Array.isArray(e.consumers) ||
          !e.sources.length ||
          !e.consumers.length ||
          e.sources.length > 100 ||
          e.consumers.length > 100
        )
          throw new IdentityError(422, 'MAPPING_INVALID');
        links += e.sources.length * e.consumers.length;
        if (links > 10000) throw new IdentityError(422, 'MAPPING_LIMIT');
        for (const refs of [e.sources, e.consumers]) {
          if (new Set(refs.map(refKey)).size !== refs.length)
            throw new IdentityError(422, 'MAPPING_DUPLICATE_REF');
          for (const ref of refs) await this.adaptations.authorizeRef(c, actor, projectId, ref);
        }
      }
      const previous = Number(
        (
          await c.query(
            'SELECT coalesce(max(version),0) n FROM adaptation_mappings WHERE organization_id=$1 AND project_id=$2 AND adaptation_id=$3',
            [actor.organizationId, projectId, profile.adaptation_id],
          )
        ).rows[0].n,
      );
      if (previous !== expectedVersion) throw new IdentityError(412, 'MAPPING_VERSION_CONFLICT');
      const id = randomUUID(),
        hash = contentHash(canonicalJson(entries));
      await c.query(
        'INSERT INTO adaptation_mappings(id,organization_id,project_id,adaptation_id,profile_id,version,entries,canonical_hash) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          id,
          actor.organizationId,
          projectId,
          profile.adaptation_id,
          profileId,
          previous + 1,
          JSON.stringify(entries),
          hash,
        ],
      );
      return { id, version: previous + 1, hash };
    });
  }
  async validateLinks(c: PoolClient, actor: Actor, projectId: string, mapping: MappingVersion) {
    const invalid: { entryId: string; side: string; index: number; code: string }[] = [];
    for (const e of mapping.entries)
      for (const side of ['sources', 'consumers'] as const)
        for (const [index, ref] of e[side].entries())
          try {
            await this.adaptations.authorizeRef(c, actor, projectId, ref);
          } catch (error) {
            if (!(error instanceof IdentityError)) throw error;
            invalid.push({
              entryId: error.status === 403 ? 'redacted' : e.id,
              side,
              index,
              code: error.code,
            });
          }
    return invalid;
  }
  async graphIn(c: PoolClient, actor: Actor, projectId: string) {
    await this.adaptations.works.projects.load(c, actor, projectId, 'works.read');
    const maps = await latestMappings(c, actor.organizationId, projectId);
    const valid: MappingVersion[] = [],
      invalidLinks: Awaited<ReturnType<AdaptationMappings['validateLinks']>> = [];
    for (const map of maps) {
      const invalid = await this.validateLinks(c, actor, projectId, map);
      if (!invalid.length) valid.push(map);
      else invalidLinks.push(...invalid);
    }
    if (
      valid.reduce(
        (n, m) => n + m.entries.reduce((n, e) => n + e.sources.length * e.consumers.length, 0),
        0,
      ) > 10000
    )
      throw new IdentityError(422, 'DEPENDENCY_GRAPH_LIMIT');
    return { maps: valid, edges: dependencyEdges(valid), invalidLinks };
  }
  graph(
    actor: Actor,
    projectId: string,
    sources: VersionRef[],
    transitive = true,
    reverse = false,
  ) {
    return this.adaptations.works.projects.run(actor, async (c) => {
      if (!sources.length || sources.length > 100)
        throw new IdentityError(422, 'GRAPH_SOURCES_INVALID');
      for (const ref of sources) await this.adaptations.authorizeRef(c, actor, projectId, ref);
      const graph = await this.graphIn(c, actor, projectId);
      return {
        ...traverseDependencies(
          reverse ? graph.edges.map((e) => ({ ...e, from: e.to, to: e.from })) : graph.edges,
          sources,
          transitive,
        ),
        invalidLinks: graph.invalidLinks,
        mapVersions: graph.maps.map((m) => ({ id: m.id, version: m.version })),
      };
    });
  }
  get(actor: Actor, projectId: string, id: string) {
    return this.adaptations.works.projects.run(actor, async (c) => {
      await this.adaptations.works.projects.load(c, actor, projectId, 'works.read');
      const row = (
        await c.query<MappingVersion>(
          'SELECT * FROM adaptation_mappings WHERE organization_id=$1 AND project_id=$2 AND id=$3',
          [actor.organizationId, projectId, id],
        )
      ).rows[0];
      if (!row) throw new IdentityError(404, 'MAPPING_NOT_FOUND');
      for (const e of row.entries)
        for (const ref of [...e.sources, ...e.consumers])
          await this.adaptations.authorizeRef(c, actor, projectId, ref);
      return row;
    });
  }
}
