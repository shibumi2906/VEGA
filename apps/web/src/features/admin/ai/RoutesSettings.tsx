import { ui } from '@vega/i18n';
import type { ModelRoute } from '@vega/domain';
export function RoutesSettings({
  routes,
  allowed,
  onSave,
}: {
  routes: readonly ModelRoute[];
  allowed: string[];
  onSave: (routes: string[]) => void;
}) {
  return (
    <fieldset>
      <legend>{ui('ui.93927d9358e9')}</legend>
      <p>{ui('ui.1e2dd18d1707')}</p>
      {routes.map((r) => (
        <label key={r.id} style={{ display: 'block' }}>
          <input
            type="checkbox"
            checked={allowed.includes(r.id)}
            onChange={(e) =>
              onSave(e.target.checked ? [...allowed, r.id] : allowed.filter((id) => id !== r.id))
            }
          />
          {r.capability} · {r.model.id}
          {ui('ui.aaca4567c964')}
          {r.version}
        </label>
      ))}
    </fieldset>
  );
}
