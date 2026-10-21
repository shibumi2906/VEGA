import { useEffect, useState } from 'react';
import { textBase, textRequest, type TextScope } from '../collaboration/TextWorkspace';
interface Preview {
  token: string;
  ready: boolean;
  base: string;
  target: string;
  source: string;
  structuralError: string | null;
  conflicts: { key: string; field: string; target: unknown; source: unknown }[];
}
export function MergePanel({ scope, csrf }: { scope: TextScope; csrf: string }) {
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]),
    [sourceBranchId, setSource] = useState(''),
    [choices, setChoices] = useState<Record<string, 'target' | 'source'>>({}),
    [preview, setPreview] = useState<Preview | null>(null),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [confirmed, setConfirmed] = useState(false);
  const path = textBase(scope);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void textRequest(path + '/branches', csrf)
      .then(setBranches)
      .catch((e) => setMessage(String(e)));
  }, [path, csrf]);
  return (
    <section aria-label="Слияние веток">
      <h3>Слияние веток</h3>
      <label>
        Исходная ветка
        <select
          disabled={busy}
          value={sourceBranchId}
          onChange={(e) => {
            setSource(e.target.value);
            setChoices({});
            setPreview(null);
            setConfirmed(false);
          }}
        >
          <option value="">Выберите ветку</option>
          {branches
            .filter((b) => b.id !== scope.branchId)
            .map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
        </select>
      </label>
      <button
        disabled={!sourceBranchId || busy}
        onClick={() =>
          void run(async () => {
            setPreview(
              await textRequest(path + '/merge-preview', csrf, { sourceBranchId, choices }),
            );
            setConfirmed(false);
          })
        }
      >
        Проверить слияние
      </button>
      {preview && (
        <>
          <p>
            Общий предок: {preview.base}. Родители: {preview.target}, {preview.source}
          </p>
          {preview.conflicts.map((c) => (
            <fieldset key={c.key}>
              <legend>{c.key}</legend>
              <pre>{JSON.stringify({ target: c.target, source: c.source }, null, 2)}</pre>
              {(['target', 'source'] as const).map((side) => (
                <label key={side}>
                  <input
                    disabled={busy}
                    type="radio"
                    name={c.key}
                    checked={choices[c.key] === side}
                    onChange={() => {
                      setChoices({ ...choices, [c.key]: side });
                      setPreview({ ...preview, ready: false });
                      setConfirmed(false);
                    }}
                  />
                  {side === 'target' ? 'Текущая ветка' : 'Исходная ветка'}
                </label>
              ))}
            </fieldset>
          ))}
          {preview.structuralError && <p role="alert">{preview.structuralError}</p>}
          <label>
            <input
              type="checkbox"
              disabled={busy || !preview.ready}
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            Подтверждаю результат слияния двух редакций
          </label>
          <button
            disabled={busy || !preview.ready || !confirmed}
            onClick={() =>
              void run(async () => {
                const result = await textRequest(path + '/merge-commit', csrf, {
                  sourceBranchId,
                  choices,
                  token: preview.token,
                });
                setMessage(
                  'Создана редакция ' + result.id + '. Откройте документ заново для новой эпохи.',
                );
                setPreview(null);
              })
            }
          >
            Создать объединённую редакцию
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
