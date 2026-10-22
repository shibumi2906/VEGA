import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  initialNarrativeState,
  evaluateCondition,
  validateCondition,
  validateVariables,
  applyEffects,
  type Condition,
  type Effect,
} from '../../../packages/domain/dist/narrative/conditions.js';
const fixture = JSON.parse(
  readFileSync('tests/fixtures/studios/narrative/conditions.json', 'utf8'),
);
test('118: typed condition AST and deterministic transactional effects', () => {
  const vars = fixture.variables,
    state = initialNarrativeState(vars),
    effects = fixture.effects as Effect[];
  assert.equal(applyEffects(vars, state, effects).score, fixture.expectedScore);
  assert.equal(state.score, 1);
  assert.equal(applyEffects(vars, state, [...effects].reverse()).score, 3);
  assert.ok(
    evaluateCondition(vars, state, {
      kind: 'and',
      args: [
        { kind: 'not', arg: { kind: 'var', name: 'seen' } },
        { kind: 'in', variable: 'path', values: ['left'] },
        { kind: 'lt', left: { kind: 'var', name: 'score' }, right: { kind: 'literal', value: 2 } },
      ],
    }),
  );
  assert.throws(
    () =>
      validateCondition(vars, {
        kind: 'eq',
        left: { kind: 'var', name: 'score' },
        right: { kind: 'literal', value: '1' },
      }),
    /COMPARISON_TYPE/,
  );
  assert.throws(
    () => validateCondition(vars, { kind: 'var', name: 'missing' }),
    /UNKNOWN_VARIABLE/,
  );
  assert.throws(
    () => applyEffects(vars, state, [{ kind: 'set', variable: 'seen', value: 'true' }]),
    /TYPE_OR_BOUNDS/,
  );
  assert.throws(
    () => applyEffects(vars, state, [{ kind: 'increment', variable: 'score', amount: 10 }]),
    /TYPE_OR_BOUNDS/,
  );
  assert.equal(state.score, 1);
  assert.throws(
    () =>
      applyEffects(vars, state, [
        { kind: 'set', variable: 'score', value: 8 },
        { kind: 'increment', variable: 'score', amount: 3 },
      ]),
    /TYPE_OR_BOUNDS/,
  );
  assert.equal(state.score, 1);
  assert.throws(
    () =>
      validateCondition(vars, {
        kind: 'lt',
        left: { kind: 'var', name: 'name' },
        right: { kind: 'literal', value: 'z' },
      }),
    /INTEGER_REQUIRED/,
  );
  assert.throws(
    () => validateCondition(vars, { kind: 'in', variable: 'path', values: ['unknown'] }),
    /ENUM_CONDITION/,
  );
  assert.throws(
    () => validateCondition(vars, { kind: 'eval', code: 'process.exit()' } as unknown as Condition),
    /OPERATOR/,
  );
  assert.throws(
    () => validateVariables(JSON.parse('{"__proto__":{"type":"boolean","initial":false}}')),
    /VARIABLE_NAME/,
  );
  assert.throws(
    () => applyEffects(vars, state, [{ kind: 'set', variable: 'score', value: NaN }]),
    /LITERAL/,
  );
  let deep: Condition = { kind: 'literal', value: true };
  for (let i = 0; i < 34; i++) deep = { kind: 'not', arg: deep };
  assert.throws(() => validateCondition(vars, deep), /AST_LIMIT/);
});
