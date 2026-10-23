import { ui } from '@vega/i18n';
import type { Condition, Variables } from '@vega/domain/narrative/conditions';
import { ValueInput } from './ValueInput';
export function ConditionForm({
  value,
  onChange,
  variables,
  path = 'condition',
}: {
  value: Condition;
  onChange: (c: Condition) => void;
  variables: Variables;
  path?: string;
}) {
  const literal = (): Condition => ({ kind: 'literal', value: true });
  function kind(k: string) {
    if (k === 'literal') onChange(literal());
    else if (k === 'var') onChange({ kind: 'var', name: Object.keys(variables)[0] ?? '' });
    else if (k === 'not') onChange({ kind: 'not', arg: literal() });
    else if (k === 'and' || k === 'or') onChange({ kind: k, args: [literal()] });
    else if (k === 'in')
      onChange({ kind: 'in', variable: Object.keys(variables)[0] ?? '', values: [] });
    else onChange({ kind: k as 'eq', left: literal(), right: literal() });
  }
  return (
    <fieldset>
      <legend>{path}</legend>
      <select
        aria-label={path + ' operator'}
        value={value.kind}
        onChange={(e) => kind(e.target.value)}
      >
        {['literal', 'var', 'eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'and', 'or', 'not', 'in'].map(
          (k) => (
            <option key={k}>{k}</option>
          ),
        )}
      </select>
      {value.kind === 'literal' && (
        <>
          <select
            aria-label={path + ' literal type'}
            value={typeof value.value}
            onChange={(e) =>
              onChange({
                kind: 'literal',
                value: e.target.value === 'boolean' ? true : e.target.value === 'number' ? 0 : '',
              })
            }
          >
            <option value="boolean">{ui('ui.bf84d3d60e93')}</option>
            <option value="number">{ui('ui.12886f9d0005')}</option>
            <option value="string">{ui('ui.473287f8298d')}</option>
          </select>
          <ValueInput
            label={path + ' literal value'}
            type={
              typeof value.value === 'number'
                ? 'integer'
                : typeof value.value === 'boolean'
                  ? 'boolean'
                  : 'string'
            }
            value={value.value}
            onChange={(v) => onChange({ kind: 'literal', value: v })}
          />
        </>
      )}
      {value.kind === 'var' && (
        <select
          aria-label={path + ' variable'}
          value={value.name}
          onChange={(e) => onChange({ kind: 'var', name: e.target.value })}
        >
          <option value="">{ui('ui.38aa0ac1ffe1')}</option>
          {Object.keys(variables).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      )}
      {value.kind === 'in' && (
        <>
          <select
            aria-label={path + ' enum variable'}
            value={value.variable}
            onChange={(e) => onChange({ ...value, variable: e.target.value })}
          >
            <option value="">{ui('ui.38aa0ac1ffe1')}</option>
            {Object.keys(variables).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <input
            aria-label={path + ' enum values'}
            value={value.values.join(',')}
            onChange={(e) =>
              onChange({ ...value, values: e.target.value.split(',').filter(Boolean) })
            }
          />
        </>
      )}
      {value.kind === 'not' && (
        <ConditionForm
          value={value.arg}
          variables={variables}
          path={path + '.not'}
          onChange={(arg) => onChange({ ...value, arg })}
        />
      )}
      {(value.kind === 'and' || value.kind === 'or') && (
        <>
          {value.args.map((arg, i) => (
            <ConditionForm
              key={i}
              value={arg}
              variables={variables}
              path={path + '.' + i}
              onChange={(c) =>
                onChange({ ...value, args: value.args.map((a, j) => (i === j ? c : a)) })
              }
            />
          ))}
          <button onClick={() => onChange({ ...value, args: [...value.args, literal()] })}>
            {ui('ui.fa0a86651f7d')}
          </button>
        </>
      )}
      {'left' in value && (
        <>
          <ConditionForm
            value={value.left}
            variables={variables}
            path={path + '.left'}
            onChange={(left) => onChange({ ...value, left })}
          />
          <ConditionForm
            value={value.right}
            variables={variables}
            path={path + '.right'}
            onChange={(right) => onChange({ ...value, right })}
          />
        </>
      )}
    </fieldset>
  );
}
