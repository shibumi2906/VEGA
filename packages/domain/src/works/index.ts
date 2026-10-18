import { createHash } from 'node:crypto';
export const workStates = [
  'working',
  'editing',
  'approved',
  'release_preparation',
  'released',
  'archived',
] as const;
export type NodeKind = 'root' | 'scene' | 'shot' | 'character' | 'location' | 'beat' | 'comment';
/** VEGA canonical JSON v1: sorted UTF-16 keys, preserved strings/array order, finite JSON numbers. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))
      throw new Error('CANONICAL_NUMBER_INVALID');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return '[' + Array.from(value, canonicalJson).join(',') + ']';
  if (
    typeof value === 'object' &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
  ) {
    if (Object.getOwnPropertySymbols(value).length) throw new Error('CANONICAL_OBJECT_INVALID');
    const descriptors = Object.getOwnPropertyDescriptors(value);
    return (
      '{' +
      Object.keys(descriptors)
        .sort()
        .map((key) => {
          const entry = descriptors[key]!;
          if (!('value' in entry)) throw new Error('CANONICAL_OBJECT_INVALID');
          return JSON.stringify(key) + ':' + canonicalJson(entry.value);
        })
        .join(',') +
      '}'
    );
  }
  throw new Error('CANONICAL_VALUE_INVALID');
}
export const contentHash = (value: string) =>
  createHash('sha256').update(value, 'utf8').digest('hex');
export interface SnapshotNode {
  id: string;
  parentId: string | null;
  kind: NodeKind;
  position: number;
  data: Record<string, unknown>;
  text?: string;
}

/** Validate the complete snapshot before any writes. Block types live in data.type; kind is stable. */
export function validateSnapshot(nodes: SnapshotNode[]): void {
  const fail = () => {
    throw new Error('INVALID_WORK_AST');
  };
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  if (!Array.isArray(nodes) || !nodes.length || nodes.length > 10000) fail();
  const byId = new Map<string, SnapshotNode>();
  const positions = new Set<string>();
  for (const n of nodes) {
    if (
      !n ||
      !uuid.test(n.id) ||
      byId.has(n.id) ||
      !['root', 'scene', 'shot', 'character', 'location', 'beat', 'comment'].includes(n.kind) ||
      !Number.isInteger(n.position) ||
      n.position < 0 ||
      !n.data ||
      Array.isArray(n.data) ||
      typeof n.data !== 'object' ||
      (n.text !== undefined && typeof n.text !== 'string') ||
      (n.data.type !== undefined && (typeof n.data.type !== 'string' || !n.data.type.trim())) ||
      (n.kind === 'root' ? n.parentId !== null : typeof n.parentId !== 'string')
    )
      fail();
    canonicalJson(n.data);
    const slot = JSON.stringify([n.parentId, n.position]);
    if (positions.has(slot)) fail();
    positions.add(slot);
    byId.set(n.id, n);
  }
  if (nodes.filter((n) => n.kind === 'root').length !== 1) fail();
  for (const n of nodes) {
    if (n.parentId !== null && !byId.has(n.parentId)) fail();
    if (n.kind === 'shot' && byId.get(n.parentId!)?.kind !== 'scene') fail();
    const seen = new Set<string>();
    let cursor: SnapshotNode | undefined = n;
    while (cursor) {
      if (seen.has(cursor.id)) fail();
      seen.add(cursor.id);
      cursor = cursor.parentId === null ? undefined : byId.get(cursor.parentId);
    }
  }
}
export interface RevisionChange {
  type: 'add' | 'delete' | 'move' | 'type-change' | 'update';
  nodeId: string;
  before: SnapshotNode | null;
  after: SnapshotNode | null;
}
export function diffSnapshots(before: SnapshotNode[], after: SnapshotNode[]): RevisionChange[] {
  const a = new Map(before.map((n) => [n.id, n])),
    b = new Map(after.map((n) => [n.id, n]));
  const changes: RevisionChange[] = [];
  for (const id of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const old = a.get(id),
      next = b.get(id);
    const emit = (type: RevisionChange['type']) =>
      changes.push({ type, nodeId: id, before: old ?? null, after: next ?? null });
    if (!old) emit('add');
    else if (!next) emit('delete');
    else {
      if (old.parentId !== next.parentId || old.position !== next.position) emit('move');
      if (old.kind !== next.kind || old.data.type !== next.data.type) emit('type-change');
      const { type: oldType, ...oldData } = old.data,
        { type: nextType, ...nextData } = next.data;
      void oldType;
      void nextType;
      if (canonicalJson(oldData) !== canonicalJson(nextData) || old.text !== next.text)
        emit('update');
    }
  }
  return changes;
}
