import type { NarrativeValue, VariableDefinition } from '@vega/domain/narrative/conditions';
export function ValueInput({
  label,
  type,
  value,
  onChange,
}: {
  label: string;
  type: VariableDefinition['type'];
  value: NarrativeValue;
  onChange: (value: NarrativeValue) => void;
}) {
  return type === 'boolean' ? (
    <select
      aria-label={label}
      value={String(value)}
      onChange={(e) => onChange(e.target.value === 'true')}
    >
      <option>true</option>
      <option>false</option>
    </select>
  ) : (
    <input
      aria-label={label}
      type={type === 'integer' ? 'number' : 'text'}
      value={String(value)}
      onChange={(e) => onChange(type === 'integer' ? Number(e.target.value) : e.target.value)}
    />
  );
}
