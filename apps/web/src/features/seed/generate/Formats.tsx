import { ui } from '@vega/i18n';
import { useEffect, useState } from 'react';
import { textRequest } from '../../collaboration/TextWorkspace';
export function GenerationFormats({
  projectId,
  csrf,
  selected,
  onChange,
}: {
  projectId: string;
  csrf: string;
  selected: string[];
  onChange: (value: string[]) => void;
}) {
  const [formats, setFormats] = useState<{ id: string; available: boolean }[]>([]);
  useEffect(() => {
    void textRequest(`/v1/projects/${projectId}/ai/formats`, csrf).then((r) => setFormats(r.items));
  }, [projectId, csrf]);
  return (
    <fieldset>
      <legend>{ui('ui.95ea28376212')}</legend>
      {formats.map((f) => (
        <label key={f.id}>
          <input
            type="checkbox"
            disabled={!f.available || f.id === 'screenplay'}
            checked={selected.includes(f.id)}
            onChange={(e) =>
              onChange(
                e.target.checked ? [...selected, f.id] : selected.filter((id) => id !== f.id),
              )
            }
          />
          {f.id}
          {!f.available && ' · недоступен'}
        </label>
      ))}
    </fieldset>
  );
}
