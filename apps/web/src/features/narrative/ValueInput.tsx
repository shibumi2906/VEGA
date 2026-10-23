import { ui } from '@vega/i18n';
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
      <option value="true">{ui('ui.b5bea41b6c62')}</option>
      <option value="false">{ui('ui.fcbcf165908d')}</option>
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
