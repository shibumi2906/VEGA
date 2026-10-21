import { scriptBlockType, sceneGroups, type ScriptBlock } from '@vega/domain/screenplay';
import { paginateScreenplay, type ScriptPage } from './index.js';
export interface ProductionBaseline {
  schemaVersion: 1;
  scenes: { id: string; label: string }[];
  pages: { label: string; nodeIds: string[]; lineKeys?: string[] }[];
  content: { id: string; text: string; type: string }[];
}
const letters = (n: number): string =>
  n > 26
    ? letters(Math.floor((n - 1) / 26)) + String.fromCharCode(65 + ((n - 1) % 26))
    : String.fromCharCode(64 + n);
export function lockLabels(ids: string[], baseline: { id: string; label: string }[]) {
  const known = new Map(baseline.map((b) => [b.id, b.label])),
    used = new Set(baseline.map((b) => b.label)),
    result = new Map<string, string>();
  let previous = '0';
  for (const id of ids) {
    const existing = known.get(id);
    if (existing) {
      previous = existing;
      result.set(id, existing);
      continue;
    }
    const base = previous.replace(/[A-Z]+$/, '');
    let n = 1;
    while (used.has(base + letters(n))) n++;
    const label = base + letters(n);
    used.add(label);
    result.set(id, label);
    previous = label;
  }
  return result;
}
export function productionBaseline(nodes: ScriptBlock[]): ProductionBaseline {
  return {
    schemaVersion: 1,
    scenes: sceneGroups(nodes).map((s, i) => ({ id: s.id, label: String(i + 1) })),
    pages: paginateScreenplay(nodes).map((p) => ({
      label: p.label,
      nodeIds: [...new Set(p.lines.map((l) => l.nodeId))],
      lineKeys: p.lines.map((l) => l.key),
    })),
    content: nodes
      .filter((n) => n.kind !== 'root')
      .map((n) => ({ id: n.id, text: n.text ?? '', type: scriptBlockType(n) })),
  };
}
export function contentChanges(nodes: ScriptBlock[], baseline: ProductionBaseline) {
  const old = new Map(baseline.content.map((n) => [n.id, n]));
  const current = new Map(nodes.filter((n) => n.kind !== 'root').map((n) => [n.id, n]));
  return [...new Set([...old.keys(), ...current.keys()])]
    .filter((id) => {
      const a = old.get(id),
        b = current.get(id);
      return !a || !b || a.text !== (b.text ?? '') || a.type !== scriptBlockType(b);
    })
    .sort();
}
export function lockedPages(
  nodes: ScriptBlock[],
  baseline: ProductionBaseline,
  rows = 54,
): ScriptPage[] {
  const natural = paginateScreenplay(nodes),
    byNode = new Map<string, number>(),
    byLine = new Map<string, number>();
  for (const [i, p] of baseline.pages.entries())
    for (const id of p.nodeIds) if (!byNode.has(id)) byNode.set(id, i);
  const buckets = baseline.pages.map((p) => ({ label: p.label, lines: [] as ScriptPage['lines'] }));
  for (const [i, p] of baseline.pages.entries())
    for (const key of p.lineKeys ?? []) byLine.set(key, i);
  let bucket = 0;
  for (const line of natural.flatMap((p) => p.lines)) {
    const assigned = byLine.get(line.key) ?? byNode.get(line.nodeId);
    if (assigned !== undefined) bucket = Math.max(bucket, assigned);
    if (!buckets[bucket]) buckets.push({ label: String(bucket + 1), lines: [] });
    buckets[bucket]!.lines.push(line);
  }
  const result: ScriptPage[] = [];
  for (const p of buckets) {
    if (!p.lines.length) {
      result.push({ ...p });
      continue;
    }
    for (let i = 0; i < p.lines.length; i += rows)
      result.push({
        label: i === 0 ? p.label : p.label + letters(i / rows),
        lines: p.lines.slice(i, i + rows),
      });
  }
  return result;
}
