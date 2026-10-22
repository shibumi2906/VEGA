import { refKey, type VersionRef } from './index.js';
export const dependencyTypes = [
  'adapts',
  'translates',
  'visualizes',
  'uses_asset',
  'uses_style',
  'cites',
] as const;
export interface MappingEntry {
  id: string;
  type: (typeof dependencyTypes)[number];
  description: string;
  sources: VersionRef[];
  consumers: VersionRef[];
}
export interface DependencyEdge {
  from: VersionRef;
  to: VersionRef;
  type: MappingEntry['type'];
  entryId: string;
  mapId: string;
}
export function dependencyEdges(maps: { id: string; entries: MappingEntry[] }[]): DependencyEdge[] {
  return maps.flatMap((m) =>
    m.entries.flatMap((e) =>
      e.sources.flatMap((from) =>
        e.consumers.map((to) => ({ from, to, type: e.type, entryId: e.id, mapId: m.id })),
      ),
    ),
  );
}
export function traverseDependencies(
  edges: DependencyEdge[],
  sources: VersionRef[],
  transitive = true,
) {
  const visited = new Set(sources.map(refKey)),
    queue = sources.map((ref) => ({ ref, depth: 0 })),
    consumers: { ref: VersionRef; depth: number; via: string[] }[] = [],
    links: DependencyEdge[] = [];
  for (let i = 0; i < queue.length; i++) {
    if (queue.length > 10000) throw new Error('DEPENDENCY_GRAPH_LIMIT');
    const current = queue[i]!;
    if (!transitive && current.depth > 0) continue;
    for (const edge of edges.filter((e) => refKey(e.from) === refKey(current.ref))) {
      links.push(edge);
      const key = refKey(edge.to);
      if (visited.has(key)) continue;
      visited.add(key);
      const item = { ref: edge.to, depth: current.depth + 1, via: [edge.entryId] };
      consumers.push(item);
      queue.push(item);
    }
  }
  return { consumers, links };
}
