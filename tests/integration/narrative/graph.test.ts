import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  narrativeTemplate,
  analyzeNarrative,
} from '../../../packages/domain/dist/narrative/graph.js';
test('119: structural and conditional reachability and honest bounded analysis', () => {
  const d = narrativeTemplate(randomUUID);
  assert.equal(analyzeNarrative(d).issues.length, 0);
  const empty = { ...d, entry: '', nodes: [], edges: [] };
  assert.ok(analyzeNarrative(empty).issues.some((i) => i.code === 'EMPTY_GRAPH'));
  const blocked = structuredClone(d);
  blocked.edges[0]!.condition = { kind: 'literal', value: false };
  const result = analyzeNarrative(blocked);
  assert.equal(result.structuralReachable.length, 2);
  assert.equal(result.conditionalReachable.length, 1);
  assert.ok(result.issues.some((i) => i.code === 'CONDITIONALLY_UNREACHABLE'));
  assert.ok(result.issues.some((i) => i.code === 'CONDITIONAL_DEAD_END'));
  const foreign = structuredClone(d);
  foreign.edges[0]!.to = randomUUID();
  assert.ok(
    analyzeNarrative(foreign).issues.some((i) => i.code === 'CROSS_GRAPH_OR_MISSING_ENDPOINT'),
  );
  const dead = structuredClone(d);
  dead.edges = [];
  assert.ok(analyzeNarrative(dead).issues.some((i) => i.code === 'UNINTENDED_DEAD_END'));
  assert.ok(analyzeNarrative(dead).issues.some((i) => i.code === 'STRUCTURALLY_UNREACHABLE'));
  const cycle = structuredClone(d);
  cycle.edges.push({ ...cycle.edges[0]!, id: randomUUID(), to: cycle.entry });
  assert.ok(analyzeNarrative(cycle).issues.some((i) => i.code === 'CYCLE_FORBIDDEN'));
  cycle.cyclePolicy = 'bounded';
  assert.equal(analyzeNarrative(cycle).analysis_incomplete, false);
  const large = structuredClone(d);
  large.cyclePolicy = 'bounded';
  large.variables = { score: { type: 'integer', min: 0, max: 1000000, initial: 0 } };
  large.edges = [
    {
      id: randomUUID(),
      from: large.entry,
      to: large.entry,
      label: 'Next',
      condition: { kind: 'literal', value: true },
      effects: [{ kind: 'increment', variable: 'score', amount: 1 }],
    },
  ];
  large.analysis.maxStates = 2;
  const limited = analyzeNarrative(large);
  assert.equal(limited.analysis_incomplete, true);
  assert.equal(limited.reason, 'maxStates');
  assert.ok(limited.issues.some((i) => i.code === 'ANALYSIS_INCOMPLETE'));
  assert.ok(!limited.issues.some((i) => i.code === 'CONDITIONALLY_UNREACHABLE'));
});
