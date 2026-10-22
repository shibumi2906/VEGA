import { GenerationFormats } from '../../seed/generate/Formats';
import { useEffect, useState } from 'react';
import { textRequest } from '../../collaboration/TextWorkspace';
import { BudgetPanel, type AiQuote } from '../../budgets/BudgetPanel';
interface PlanView {
  id: string;
  confirmed_at?: string | null;
  document: {
    strictMode: boolean;
    assumptions: { id: string; statement: string }[];
    proposedFacts: { statement: string }[];
    chunks: { sceneId: string; heading: string; targetWords: number; dependsOn: string[] }[];
  };
}
export function StoryPlanPanel({ projectId, csrf }: { projectId: string; csrf: string }) {
  const [batch, setBatch] = useState<{
    id: string;
    jobs: { id: string; format: string; state: string; error: string | null }[];
    partialSuccess: boolean;
  } | null>(null);
  const [formats, setFormats] = useState(['screenplay']);
  const base = `/v1/projects/${projectId}/ai/plans`;
  const [quote, setQuote] = useState<AiQuote | null>(null),
    [message, setMessage] = useState('');
  const [seed, setSeed] = useState(''),
    [count, setCount] = useState(3),
    [words, setWords] = useState(40),
    [strict, setStrict] = useState(false),
    [plan, setPlan] = useState<PlanView | null>(null),
    [items, setItems] = useState<PlanView[]>([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const refresh = async () => setItems((await textRequest(base, csrf)).items);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void run(refresh);
  }, [projectId]);
  useEffect(() => {
    setQuote(null);
    setMessage('');
  }, [plan?.id]);
  return (
    <section aria-label="План генерации">
      <h3>План генерации · Fake</h3>
      <p>
        Замысел можно оставить пустым. Неизвестные сведения остаются предположениями. По умолчанию
        отдельное согласование плана не требуется.
      </p>
      {error && <p role="alert">{error}</p>}
      <fieldset disabled={busy}>
        <legend>Замысел</legend>
        <label>
          Описание замысла
          <textarea value={seed} onChange={(e) => setSeed(e.target.value)} rows={4} />
        </label>
        <label>
          Количество сцен
          <input
            type="number"
            min="1"
            max="100"
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
          />
        </label>
        <label>
          Целевая длина сцены в словах
          <input
            type="number"
            min="20"
            max="1000"
            value={words}
            onChange={(e) => setWords(Number(e.target.value))}
          />
        </label>
        <label>
          <input type="checkbox" checked={strict} onChange={(e) => setStrict(e.target.checked)} />
          Строгий режим с подтверждением плана
        </label>
        <button
          onClick={() =>
            void run(async () => {
              const result = await textRequest(base, csrf, {
                seed: { synopsis: seed },
                sceneCount: count,
                targetWords: words,
                strictMode: strict,
              });
              setPlan({ id: result.id, document: result.document });
              await refresh();
            })
          }
        >
          Создать план
        </button>
      </fieldset>
      <button disabled={busy} onClick={() => void run(refresh)}>
        Обновить планы
      </button>
      {items.map((p, i) => (
        <button key={p.id} onClick={() => setPlan(p)}>
          План {items.length - i} · {p.document.chunks.length} сцен
        </button>
      ))}
      {plan && (
        <section aria-label="Содержание плана">
          <GenerationFormats
            projectId={projectId}
            csrf={csrf}
            selected={formats}
            onChange={setFormats}
          />
          <h4>Предложенный канон</h4>
          {plan.document.proposedFacts.map((f, i) => (
            <p key={i}>Из замысла, предложено: {f.statement}</p>
          ))}
          <h4>Предположения</h4>
          {plan.document.assumptions.map((a) => (
            <p key={a.id}>{a.statement}</p>
          ))}
          <h4>Сцены и контрольные точки</h4>
          <ol>
            {plan.document.chunks.map((c) => (
              <li key={c.sceneId}>
                {c.heading} · {c.targetWords} слов ·{' '}
                {c.dependsOn.length ? 'после предыдущей сцены' : 'начальная сцена'}
              </li>
            ))}
          </ol>
          <p>
            {plan.document.strictMode
              ? 'Строгий режим'
              : 'Можно запускать без промежуточного подтверждения'}
          </p>
          {plan.document.strictMode && !plan.confirmed_at && (
            <button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await textRequest(base + '/' + plan.id + '/confirm', csrf, {});
                  setPlan(await textRequest(base + '/' + plan.id, csrf));
                  await refresh();
                })
              }
            >
              Подтвердить план для строгого режима
            </button>
          )}
          <button
            disabled={busy}
            onClick={() =>
              void run(async () =>
                setQuote(
                  await textRequest(`/v1/projects/${projectId}/ai/quotes`, csrf, {
                    routeId: 'screenplay.scene-fake-1',
                    capability: 'screenplay.scene',
                    maxUnits: Math.max(...plan.document.chunks.map((c) => c.targetWords)) * 2 + 100,
                    chunks: plan.document.chunks.length,
                  }),
                ),
              )
            }
          >
            Рассчитать весь сценарий
          </button>
          {quote && (
            <>
              <BudgetPanel account={null} quote={quote} />
              <button
                disabled={busy || (plan.document.strictMode && !plan.confirmed_at)}
                onClick={() =>
                  void run(async () => {
                    setBatch(
                      await textRequest(
                        `/v1/projects/${projectId}/ai/batches`,
                        csrf,
                        {
                          key: quote.id,
                          formats,
                          planId: plan.id,
                          quoteId: quote.id,
                        },
                        quote.id,
                      ),
                    );
                    setQuote(null);
                    setMessage(
                      'Генерация поставлена в очередь. Прогресс доступен в центре заданий, итог — в AI предложениях.',
                    );
                  })
                }
              >
                Запустить полный сценарий
              </button>
            </>
          )}
        </section>
      )}
      {batch && (
        <section aria-label="Статус общего batch">
          <button
            onClick={() =>
              void run(async () =>
                setBatch(
                  await textRequest(`/v1/projects/${projectId}/ai/batches/${batch.id}`, csrf),
                ),
              )
            }
          >
            Обновить общий batch
          </button>
          {batch.partialSuccess && <p>Часть результатов готова</p>}
          <ul>
            {batch.jobs.map((j) => (
              <li key={j.id}>
                {j.format}: {j.state} {j.error}
              </li>
            ))}
          </ul>
        </section>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
