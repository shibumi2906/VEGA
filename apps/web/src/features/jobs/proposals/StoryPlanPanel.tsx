import { operatorError, stateLabel } from '@vega/i18n';
import { ui } from '@vega/i18n';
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
      setError(operatorError(e));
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
    <section aria-label={ui('ui.795784584682')}>
      <h3>{ui('ui.164048a0c5a4')}</h3>
      <p>{ui('ui.d594bbe1f187')}</p>
      {error && <p role="alert">{error}</p>}
      <fieldset disabled={busy}>
        <legend>{ui('ui.cfa2d35671ef')}</legend>
        <label>
          {ui('ui.7ac16a670cb5')}
          <textarea value={seed} onChange={(e) => setSeed(e.target.value)} rows={4} />
        </label>
        <label>
          {ui('ui.e5fb10d684ec')}
          <input
            type="number"
            min="1"
            max="100"
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
          />
        </label>
        <label>
          {ui('ui.3e71190a2ebf')}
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
          {ui('ui.75ddc5bbb475')}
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
          {ui('ui.ee03cc400bb3')}
        </button>
      </fieldset>
      <button disabled={busy} onClick={() => void run(refresh)}>
        {ui('ui.6d9ebb5de7fa')}
      </button>
      {items.map((p, i) => (
        <button key={p.id} onClick={() => setPlan(p)}>
          {ui('ui.4cd3cc28b415')}
          {items.length - i} · {p.document.chunks.length}
          {ui('ui.39881a411880')}
        </button>
      ))}
      {plan && (
        <section aria-label={ui('ui.a5968bd262ef')}>
          <GenerationFormats
            projectId={projectId}
            csrf={csrf}
            selected={formats}
            onChange={setFormats}
          />
          <h4>{ui('ui.213a3b4b9a14')}</h4>
          {plan.document.proposedFacts.map((f, i) => (
            <p key={i}>
              {ui('ui.ccf472531293')}
              {f.statement}
            </p>
          ))}
          <h4>{ui('ui.dbe01701c454')}</h4>
          {plan.document.assumptions.map((a) => (
            <p key={a.id}>{a.statement}</p>
          ))}
          <h4>{ui('ui.d07c54bd0c95')}</h4>
          <ol>
            {plan.document.chunks.map((c) => (
              <li key={c.sceneId}>
                {c.heading} · {c.targetWords}
                {ui('ui.ceb1f842f8e3')}{' '}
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
              {ui('ui.4f42a98c2a44')}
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
            {ui('ui.0c7fa2c559fb')}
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
                    setMessage(ui('ui.549cb00cfc86'));
                  })
                }
              >
                {ui('ui.7921891dbc88')}
              </button>
            </>
          )}
        </section>
      )}
      {batch && (
        <section aria-label={ui('ui.ad2c0d93eaa2')}>
          <button
            onClick={() =>
              void run(async () =>
                setBatch(
                  await textRequest(`/v1/projects/${projectId}/ai/batches/${batch.id}`, csrf),
                ),
              )
            }
          >
            {ui('ui.4e814fd8cc0c')}
          </button>
          {batch.partialSuccess && <p>{ui('ui.3f4bc7dcb017')}</p>}
          <ul>
            {batch.jobs.map((j) => (
              <li key={j.id}>
                {j.format}: {stateLabel(j.state)} {j.error}
              </li>
            ))}
          </ul>
        </section>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
