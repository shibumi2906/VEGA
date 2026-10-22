import {
  validateVariables,
  validateCondition,
  validateEffects,
  initialNarrativeState,
  evaluateCondition,
  applyEffects,
  type Variables,
  type Condition,
  type Effect,
  type NarrativeState,
} from './conditions.js';
export interface NarrativeNode {
  id: string;
  title: string;
  text: string;
  ending: boolean;
  x: number;
  y: number;
}
export interface NarrativeEdge {
  id: string;
  from: string;
  to: string;
  label: string;
  condition: Condition;
  effects: Effect[];
}
export interface NarrativeGraph {
  schemaVersion: 1;
  title: string;
  variables: Variables;
  entry: string;
  nodes: NarrativeNode[];
  edges: NarrativeEdge[];
  cyclePolicy: 'forbid' | 'bounded';
  analysis: { maxStates: number; maxTransitions: number; maxDepth: number };
}
export interface NarrativeIssue {
  code: string;
  severity: 'error' | 'warning';
  nodeId?: string;
  edgeId?: string;
  reason?: string;
}
const uuid = (s: unknown) => typeof s === 'string' && /^[a-f0-9-]{36}$/i.test(s);
const text = (s: unknown, max: number) => typeof s === 'string' && s.length <= max;
export function validateGraphShape(d: NarrativeGraph) {
  if (
    !d ||
    d.schemaVersion !== 1 ||
    !text(d.title, 300) ||
    !d.title.trim() ||
    !Array.isArray(d.nodes) ||
    d.nodes.length > 500 ||
    !Array.isArray(d.edges) ||
    d.edges.length > 2000 ||
    !['forbid', 'bounded'].includes(d.cyclePolicy) ||
    !d.analysis
  )
    throw new Error('NARRATIVE_GRAPH_SCHEMA');
  for (const [key, max] of [
    ['maxStates', 10000],
    ['maxTransitions', 50000],
    ['maxDepth', 1000],
  ] as const) {
    const n = d.analysis[key];
    if (!Number.isSafeInteger(n) || n < 1 || n > max) throw new Error('NARRATIVE_ANALYSIS_BOUNDS');
  }
  validateVariables(d.variables);
  const ids = new Set<string>();
  const id = (s: string) => {
    if (!uuid(s) || ids.has(s)) throw new Error('NARRATIVE_DUPLICATE_OR_INVALID_ID');
    ids.add(s);
  };
  for (const n of d.nodes) {
    id(n.id);
    if (
      !text(n.title, 300) ||
      !text(n.text, 10000) ||
      typeof n.ending !== 'boolean' ||
      !Number.isFinite(n.x) ||
      !Number.isFinite(n.y) ||
      Math.abs(n.x) > 100000 ||
      Math.abs(n.y) > 100000
    )
      throw new Error('NARRATIVE_NODE_INVALID');
  }
  for (const e of d.edges) {
    id(e.id);
    if (!uuid(e.from) || !uuid(e.to) || !text(e.label, 1000))
      throw new Error('NARRATIVE_EDGE_INVALID');
    validateCondition(d.variables, e.condition);
    validateEffects(d.variables, e.effects);
  }
}
export function analyzeNarrative(d: NarrativeGraph) {
  const issues: NarrativeIssue[] = [];
  try {
    validateGraphShape(d);
  } catch (e) {
    return {
      issues: [
        {
          code: 'GRAPH_SCHEMA_INVALID',
          severity: 'error' as const,
          reason: e instanceof Error ? e.message : 'invalid',
        },
      ],
      structuralReachable: [] as string[],
      conditionalReachable: [] as string[],
      analysis_incomplete: true,
      reason: 'invalid graph',
      states: 0,
      transitions: 0,
    };
  }
  const nodes = new Map(d.nodes.map((n) => [n.id, n])),
    out = new Map<string, NarrativeEdge[]>();
  if (!d.nodes.length) issues.push({ code: 'EMPTY_GRAPH', severity: 'error' });
  if (!nodes.has(d.entry)) issues.push({ code: 'ENTRY_MISSING', severity: 'error' });
  if (!d.nodes.some((n) => n.ending)) issues.push({ code: 'ENDING_REQUIRED', severity: 'error' });
  for (const e of d.edges) {
    if (!nodes.has(e.from) || !nodes.has(e.to))
      issues.push({ code: 'CROSS_GRAPH_OR_MISSING_ENDPOINT', severity: 'error', edgeId: e.id });
    else out.set(e.from, [...(out.get(e.from) ?? []), e]);
  }
  for (const n of d.nodes) {
    if (!n.ending && !out.get(n.id)?.length)
      issues.push({ code: 'UNINTENDED_DEAD_END', severity: 'error', nodeId: n.id });
    if (n.ending && out.get(n.id)?.length)
      issues.push({ code: 'ENDING_HAS_EDGES', severity: 'error', nodeId: n.id });
  }
  const structural = new Set<string>();
  function visit(id: string) {
    if (structural.has(id) || !nodes.has(id)) return;
    structural.add(id);
    for (const e of out.get(id) ?? []) visit(e.to);
  }
  visit(d.entry);
  for (const n of d.nodes)
    if (!structural.has(n.id))
      issues.push({ code: 'STRUCTURALLY_UNREACHABLE', severity: 'error', nodeId: n.id });
  const done = new Set<string>(),
    active = new Set<string>();
  let cycle = false;
  function detect(id: string) {
    if (active.has(id)) {
      cycle = true;
      return;
    }
    if (done.has(id)) return;
    active.add(id);
    for (const e of out.get(id) ?? []) detect(e.to);
    active.delete(id);
    done.add(id);
  }
  for (const n of d.nodes) detect(n.id);
  if (cycle && d.cyclePolicy === 'forbid')
    issues.push({ code: 'CYCLE_FORBIDDEN', severity: 'error' });
  const conditional = new Set<string>(),
    seen = new Set<string>(),
    queue: { id: string; state: NarrativeState; depth: number }[] = [];
  let transitions = 0,
    reason = '';
  if (nodes.has(d.entry))
    queue.push({ id: d.entry, state: initialNarrativeState(d.variables), depth: 0 });
  const key = (id: string, state: NarrativeState) =>
    id +
    JSON.stringify(
      Object.keys(state)
        .sort()
        .map((k) => [k, state[k]]),
    );
  while (queue.length) {
    const item = queue.shift()!,
      k = key(item.id, item.state);
    if (seen.has(k)) continue;
    if (seen.size >= d.analysis.maxStates) {
      reason = 'maxStates';
      break;
    }
    seen.add(k);
    conditional.add(item.id);
    const node = nodes.get(item.id)!;
    if (node.ending) continue;
    let enabled = 0;
    for (const e of out.get(item.id) ?? []) {
      if (++transitions > d.analysis.maxTransitions) {
        reason = 'maxTransitions';
        break;
      }
      if (!evaluateCondition(d.variables, item.state, e.condition)) continue;
      enabled++;
      let next: NarrativeState;
      try {
        next = applyEffects(d.variables, item.state, e.effects);
      } catch (error) {
        issues.push({
          code: 'EFFECT_RUNTIME_ERROR',
          severity: 'error',
          edgeId: e.id,
          reason: error instanceof Error ? error.message : 'effect failed',
        });
        continue;
      }
      if (seen.has(key(e.to, next))) continue;
      if (item.depth >= d.analysis.maxDepth) {
        reason = 'maxDepth';
        continue;
      }
      queue.push({ id: e.to, state: next, depth: item.depth + 1 });
      if (queue.length > d.analysis.maxTransitions) {
        reason = 'queueLimit';
        break;
      }
    }
    if (!enabled) issues.push({ code: 'CONDITIONAL_DEAD_END', severity: 'error', nodeId: item.id });
    if (reason) break;
  }
  if (reason) issues.push({ code: 'ANALYSIS_INCOMPLETE', severity: 'warning', reason });
  else
    for (const n of d.nodes)
      if (structural.has(n.id) && !conditional.has(n.id))
        issues.push({ code: 'CONDITIONALLY_UNREACHABLE', severity: 'error', nodeId: n.id });
  return {
    issues: issues.filter(
      (i, index, list) => list.findIndex((j) => JSON.stringify(j) === JSON.stringify(i)) === index,
    ),
    structuralReachable: [...structural],
    conditionalReachable: [...conditional],
    analysis_incomplete: !!reason,
    reason: reason || null,
    states: seen.size,
    transitions,
  };
}
export function narrativeTemplate(id: () => string): NarrativeGraph {
  const start = id(),
    end = id();
  return {
    schemaVersion: 1,
    title: 'Branching story',
    variables: { visited: { type: 'boolean', initial: false } },
    entry: start,
    nodes: [
      { id: start, title: 'Entry', text: 'Original opening', ending: false, x: 20, y: 20 },
      { id: end, title: 'Ending', text: 'Original ending', ending: true, x: 280, y: 20 },
    ],
    edges: [
      {
        id: id(),
        from: start,
        to: end,
        label: 'Continue',
        condition: { kind: 'literal', value: true },
        effects: [{ kind: 'set', variable: 'visited', value: true }],
      },
    ],
    cyclePolicy: 'forbid',
    analysis: { maxStates: 1000, maxTransitions: 5000, maxDepth: 100 },
  };
}
