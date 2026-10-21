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
      <legend>Разрешённые AI маршруты</legend>
      <p>Тестовый режим Fake. Все модели работают локально.</p>
      {routes.map((r) => (
        <label key={r.id} style={{ display: 'block' }}>
          <input
            type="checkbox"
            checked={allowed.includes(r.id)}
            onChange={(e) =>
              onSave(e.target.checked ? [...allowed, r.id] : allowed.filter((id) => id !== r.id))
            }
          />
          {r.capability} · {r.model.id} · версия {r.version}
        </label>
      ))}
    </fieldset>
  );
}
