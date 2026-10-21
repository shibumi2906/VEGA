import { canonicalJson, validateSnapshot, type SnapshotNode } from './index.js';

export type MergeChoice = 'target' | 'source';
export interface MergeConflict {
  key: string;
  nodeId: string;
  field: string;
  base: unknown;
  target: unknown;
  source: unknown;
}
const equal = (a: unknown, b: unknown) =>
  a === undefined || b === undefined ? a === b : canonicalJson(a) === canonicalJson(b);

/** Stable IDs identify nodes; ordering, deletion and text never use last-writer-wins. */
export function mergeSnapshots(
  base: SnapshotNode[],
  target: SnapshotNode[],
  source: SnapshotNode[],
  choices: Record<string, MergeChoice> = {},
) {
  for (const snapshot of [base, target, source]) validateSnapshot(snapshot);
  const maps = [base, target, source].map((nodes) => new Map(nodes.map((n) => [n.id, n])));
  const conflicts: MergeConflict[] = [];
  const used = new Set<string>();
  const choose = (nodeId: string, field: string, b: unknown, t: unknown, s: unknown) => {
    if (equal(t, s)) return t;
    if (equal(b, t)) return s;
    if (equal(b, s)) return t;
    const key = `${nodeId}/${field}`;
    conflicts.push({ key, nodeId, field, base: b ?? null, target: t ?? null, source: s ?? null });
    if (Object.hasOwn(choices, key)) {
      used.add(key);
      if (!['target', 'source'].includes(choices[key]!)) throw new Error('MERGE_CHOICE_INVALID');
    }
    return choices[key] === 'source' ? s : t;
  };
  const nodes: SnapshotNode[] = [];
  for (const id of [...new Set([...base, ...target, ...source].map((n) => n.id))].sort()) {
    const [b, t, s] = maps.map((m) => m.get(id));
    if (!b || !t || !s) {
      const result = choose(id, 'node', b, t, s) as SnapshotNode | undefined;
      if (result) nodes.push(structuredClone(result));
      continue;
    }
    const result = { id } as SnapshotNode;
    for (const field of ['parentId', 'kind', 'position', 'text'] as const) {
      const value = choose(id, field, b[field], t[field], s[field]);
      if (value !== undefined) Object.assign(result, { [field]: value });
    }
    result.data = Object.create(null) as Record<string, unknown>;
    for (const field of new Set([
      ...Object.keys(b.data),
      ...Object.keys(t.data),
      ...Object.keys(s.data),
    ])) {
      const value = choose(id, `data.${field}`, b.data[field], t.data[field], s.data[field]);
      if (value !== undefined) result.data[field] = structuredClone(value);
    }
    nodes.push(result);
  }
  // Even resolved field choices must form a valid tree: no orphan, cycle or duplicate position.
  let structuralError: string | null = null;
  try {
    validateSnapshot(nodes);
  } catch {
    structuralError = 'MERGE_STRUCTURE_INVALID';
    const root = base.find((n) => n.kind === 'root')!.id;
    const selected = choose(root, 'structure', base, target, source) as SnapshotNode[];
    if (used.has(root + '/structure')) {
      nodes.splice(0, nodes.length, ...structuredClone(selected));
      structuralError = null;
    }
  }
  if (Object.keys(choices).some((key) => !used.has(key))) throw new Error('MERGE_CHOICE_UNKNOWN');
  const unresolved = conflicts.filter((c) => !used.has(c.key));
  return {
    nodes,
    conflicts,
    unresolved,
    structuralError,
    ready: !unresolved.length && !structuralError,
  };
}
