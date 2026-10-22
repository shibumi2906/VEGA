import { useState } from 'react';
import { textRequest } from '../../collaboration/TextWorkspace';
interface Revision {
  scope: { organizationId: string; projectId: string; workId: string; branchId: string };
  revisionId: string;
  hash: string;
  version: number;
  title: string;
}
export function ApprovalBundle({ projectId, csrf }: { projectId: string; csrf: string }) {
  const [options, setOptions] = useState<{
      revisions: Revision[];
      canon: { id: string; hash: string }[];
    }>({ revisions: [], canon: [] }),
    [chosen, setChosen] = useState<string[]>([]),
    [canonId, setCanon] = useState(''),
    [review, setReview] = useState<{ token: string } | null>(null),
    [error, setError] = useState(''),
    [reason, setReason] = useState('');
  const base = `/v1/projects/${projectId}/ai/approval`,
    selection = {
      canonId,
      revisions: options.revisions
        .filter((r) => chosen.includes(r.revisionId))
        .map(({ scope, revisionId, hash, version }) => ({ scope, revisionId, hash, version })),
    };
  async function run(fn: () => Promise<void>) {
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(String(e));
    }
  }
  return (
    <section aria-label="Итоговое утверждение">
      <h3>Канон и выбранные редакции</h3>
      <button
        onClick={() =>
          void run(async () => {
            setOptions(await textRequest(base, csrf));
            setReview(null);
          })
        }
      >
        Загрузить доступные для утверждения
      </button>
      {error && <p role="alert">{error}</p>}
      <label>
        Снимок канона
        <select
          value={canonId}
          onChange={(e) => {
            setCanon(e.target.value);
            setReview(null);
          }}
        >
          <option value="">Выберите снимок</option>
          {options.canon.map((c) => (
            <option key={c.id} value={c.id}>
              {c.id}
            </option>
          ))}
        </select>
      </label>
      {options.revisions.map((r) => (
        <label key={r.revisionId}>
          <input
            type="checkbox"
            checked={chosen.includes(r.revisionId)}
            onChange={(e) => {
              setChosen(
                e.target.checked
                  ? [...chosen, r.revisionId]
                  : chosen.filter((id) => id !== r.revisionId),
              );
              setReview(null);
            }}
          />
          {r.title} · {r.revisionId}
        </label>
      ))}
      <button
        disabled={!canonId || !chosen.length}
        onClick={() =>
          void run(async () => setReview(await textRequest(base + '/preview', csrf, { selection })))
        }
      >
        Проверить manifest, затраты и допущения
      </button>
      {review && (
        <>
          <pre>{JSON.stringify(review, null, 2)}</pre>
          <label>
            Основание решения
            <input value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <button
            disabled={!reason.trim()}
            onClick={() =>
              void run(async () => {
                await textRequest(base + '/commit', csrf, {
                  selection,
                  token: review.token,
                  reason,
                });
                setReview(null);
                setChosen([]);
                setOptions(await textRequest(base, csrf));
              })
            }
          >
            Утвердить выбранный комплект
          </button>
        </>
      )}
    </section>
  );
}
