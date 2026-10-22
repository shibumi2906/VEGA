export type NarrativeValue = boolean | number | string;
export type VariableDefinition =
  | { type: 'boolean'; initial: boolean }
  | { type: 'integer'; min: number; max: number; initial: number }
  | { type: 'enum'; values: string[]; initial: string }
  | { type: 'string'; maxLength: number; initial: string };
export type Variables = Record<string, VariableDefinition>;
export type NarrativeState = Record<string, NarrativeValue>;
export type Condition =
  | { kind: 'literal'; value: NarrativeValue }
  | { kind: 'var'; name: string }
  | { kind: 'eq' | 'ne' | 'lt' | 'lte' | 'gt' | 'gte'; left: Condition; right: Condition }
  | { kind: 'and' | 'or'; args: Condition[] }
  | { kind: 'not'; arg: Condition }
  | { kind: 'in'; variable: string; values: string[] };
export type Effect =
  | { kind: 'set'; variable: string; value: NarrativeValue }
  | { kind: 'increment' | 'decrement'; variable: string; amount: number };
function exact(value: object, fields: string[]) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).sort().join('|') !== [...fields].sort().join('|')
  )
    throw new Error('NARRATIVE_SCHEMA_INVALID');
}
function name(value: string) {
  if (
    typeof value !== 'string' ||
    !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(value) ||
    ['constructor', 'prototype', '__proto__'].includes(value)
  )
    throw new Error('NARRATIVE_VARIABLE_NAME_INVALID');
}
function definition(vars: Variables, key: string) {
  name(key);
  if (!Object.hasOwn(vars, key)) throw new Error('NARRATIVE_UNKNOWN_VARIABLE');
  return vars[key]!;
}
function scalar(value: unknown) {
  if (
    !['boolean', 'number', 'string'].includes(typeof value) ||
    (typeof value === 'number' && !Number.isSafeInteger(value)) ||
    (typeof value === 'string' && value.length > 1024)
  )
    throw new Error('NARRATIVE_LITERAL_INVALID');
}
function valueFor(def: VariableDefinition, value: NarrativeValue) {
  scalar(value);
  if (def.type === 'boolean' && typeof value === 'boolean') return;
  if (
    def.type === 'integer' &&
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= def.min &&
    value <= def.max
  )
    return;
  if (def.type === 'enum' && typeof value === 'string' && def.values.includes(value)) return;
  if (def.type === 'string' && typeof value === 'string' && value.length <= def.maxLength) return;
  throw new Error('NARRATIVE_VALUE_TYPE_OR_BOUNDS');
}
export function validateVariables(vars: Variables) {
  if (!vars || typeof vars !== 'object' || Array.isArray(vars) || Object.keys(vars).length > 100)
    throw new Error('NARRATIVE_VARIABLES_INVALID');
  for (const [key, def] of Object.entries(vars)) {
    name(key);
    if (!def || typeof def !== 'object') throw new Error('NARRATIVE_DEFINITION_INVALID');
    switch (def.type) {
      case 'boolean':
        exact(def, ['type', 'initial']);
        break;
      case 'integer':
        exact(def, ['type', 'initial', 'min', 'max']);
        if (
          !Number.isSafeInteger(def.min) ||
          !Number.isSafeInteger(def.max) ||
          def.min > def.max ||
          def.min < -1000000 ||
          def.max > 1000000
        )
          throw new Error('NARRATIVE_INTEGER_BOUNDS');
        break;
      case 'enum':
        exact(def, ['type', 'initial', 'values']);
        if (
          !Array.isArray(def.values) ||
          !def.values.length ||
          def.values.length > 50 ||
          new Set(def.values).size !== def.values.length ||
          def.values.some((v) => typeof v !== 'string' || !v.length || v.length > 100)
        )
          throw new Error('NARRATIVE_ENUM_INVALID');
        break;
      case 'string':
        exact(def, ['type', 'initial', 'maxLength']);
        if (!Number.isInteger(def.maxLength) || def.maxLength < 1 || def.maxLength > 1024)
          throw new Error('NARRATIVE_STRING_BOUNDS');
        break;
      default:
        throw new Error('NARRATIVE_DEFINITION_INVALID');
    }
    valueFor(def, def.initial);
  }
}
export function initialNarrativeState(vars: Variables): NarrativeState {
  validateVariables(vars);
  return Object.fromEntries(Object.entries(vars).map(([key, def]) => [key, def.initial]));
}
export function validateNarrativeState(vars: Variables, state: NarrativeState) {
  validateVariables(vars);
  if (!state || Object.keys(state).sort().join('|') !== Object.keys(vars).sort().join('|'))
    throw new Error('NARRATIVE_STATE_INVALID');
  for (const [key, value] of Object.entries(state)) valueFor(definition(vars, key), value);
}
interface ExpressionType {
  type: 'boolean' | 'integer' | 'string' | 'enum';
  def?: VariableDefinition;
  literal?: NarrativeValue;
}
export function validateCondition(vars: Variables, condition: Condition) {
  validateVariables(vars);
  let count = 0;
  function visit(c: Condition, depth: number): ExpressionType {
    if (!c || depth > 32 || ++count > 2000) throw new Error('NARRATIVE_AST_LIMIT');
    switch (c.kind) {
      case 'literal':
        exact(c, ['kind', 'value']);
        scalar(c.value);
        return {
          type:
            typeof c.value === 'number'
              ? 'integer'
              : typeof c.value === 'boolean'
                ? 'boolean'
                : 'string',
          literal: c.value,
        };
      case 'var': {
        exact(c, ['kind', 'name']);
        const def = definition(vars, c.name);
        return { type: def.type, def };
      }
      case 'not':
        exact(c, ['kind', 'arg']);
        if (visit(c.arg, depth + 1).type !== 'boolean')
          throw new Error('NARRATIVE_BOOLEAN_REQUIRED');
        return { type: 'boolean' };
      case 'and':
      case 'or':
        exact(c, ['kind', 'args']);
        if (
          !Array.isArray(c.args) ||
          !c.args.length ||
          c.args.length > 50 ||
          c.args.some((a) => visit(a, depth + 1).type !== 'boolean')
        )
          throw new Error('NARRATIVE_BOOLEAN_REQUIRED');
        return { type: 'boolean' };
      case 'in': {
        exact(c, ['kind', 'variable', 'values']);
        const def = definition(vars, c.variable);
        if (
          def.type !== 'enum' ||
          !Array.isArray(c.values) ||
          !c.values.length ||
          c.values.length > 50 ||
          c.values.some((v) => !def.values.includes(v))
        )
          throw new Error('NARRATIVE_ENUM_CONDITION_INVALID');
        return { type: 'boolean' };
      }
      case 'eq':
      case 'ne':
      case 'lt':
      case 'lte':
      case 'gt':
      case 'gte': {
        exact(c, ['kind', 'left', 'right']);
        const a = visit(c.left, depth + 1),
          b = visit(c.right, depth + 1);
        if (['lt', 'lte', 'gt', 'gte'].includes(c.kind)) {
          if (a.type !== 'integer' || b.type !== 'integer')
            throw new Error('NARRATIVE_INTEGER_REQUIRED');
        } else {
          const type = (v: ExpressionType) => (v.type === 'enum' ? 'string' : v.type);
          if (type(a) !== type(b)) throw new Error('NARRATIVE_COMPARISON_TYPE');
          for (const [x, y] of [
            [a, b],
            [b, a],
          ])
            if (
              x!.def?.type === 'enum' &&
              y!.literal !== undefined &&
              !x!.def.values.includes(y!.literal as string)
            )
              throw new Error('NARRATIVE_ENUM_CONDITION_INVALID');
        }
        return { type: 'boolean' };
      }
      default:
        throw new Error('NARRATIVE_OPERATOR_INVALID');
    }
  }
  if (visit(condition, 0).type !== 'boolean') throw new Error('NARRATIVE_BOOLEAN_REQUIRED');
}
export function evaluateCondition(
  vars: Variables,
  state: NarrativeState,
  condition: Condition,
): boolean {
  validateNarrativeState(vars, state);
  validateCondition(vars, condition);
  function visit(c: Condition): NarrativeValue {
    switch (c.kind) {
      case 'literal':
        return c.value;
      case 'var':
        return state[c.name]!;
      case 'not':
        return !visit(c.arg);
      case 'and':
        return c.args.every((a) => visit(a) === true);
      case 'or':
        return c.args.some((a) => visit(a) === true);
      case 'in':
        return c.values.includes(state[c.variable] as string);
      case 'eq':
        return visit(c.left) === visit(c.right);
      case 'ne':
        return visit(c.left) !== visit(c.right);
      case 'lt':
        return (visit(c.left) as number) < (visit(c.right) as number);
      case 'lte':
        return (visit(c.left) as number) <= (visit(c.right) as number);
      case 'gt':
        return (visit(c.left) as number) > (visit(c.right) as number);
      case 'gte':
        return (visit(c.left) as number) >= (visit(c.right) as number);
    }
  }
  return visit(condition) === true;
}
export function validateEffects(vars: Variables, effects: Effect[]) {
  validateVariables(vars);
  if (!Array.isArray(effects) || effects.length > 1000) throw new Error('NARRATIVE_EFFECT_LIMIT');
  for (const effect of effects) {
    const def = definition(vars, effect.variable);
    if (effect.kind === 'set') {
      exact(effect, ['kind', 'variable', 'value']);
      valueFor(def, effect.value);
    } else if (effect.kind === 'increment' || effect.kind === 'decrement') {
      exact(effect, ['kind', 'variable', 'amount']);
      if (
        def.type !== 'integer' ||
        !Number.isSafeInteger(effect.amount) ||
        effect.amount < 0 ||
        effect.amount > 2000000
      )
        throw new Error('NARRATIVE_INCREMENT_INVALID');
    } else throw new Error('NARRATIVE_EFFECT_INVALID');
  }
}
export function applyEffects(
  vars: Variables,
  state: NarrativeState,
  effects: Effect[],
): NarrativeState {
  validateNarrativeState(vars, state);
  validateEffects(vars, effects);
  const next = { ...state };
  for (const effect of effects) {
    const def = definition(vars, effect.variable);
    const value =
      effect.kind === 'set'
        ? effect.value
        : (next[effect.variable] as number) +
          (effect.kind === 'increment' ? effect.amount : -effect.amount);
    valueFor(def, value);
    next[effect.variable] = value;
  }
  return next;
}
