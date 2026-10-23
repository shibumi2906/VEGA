import { stateLabel } from '@vega/i18n';
import { ui } from '@vega/i18n';
import { useEffect, useState } from 'react';
import type { ModelRoute, SnapshotNode } from '@vega/domain';
import { textRequest, textBase } from '../../collaboration/TextWorkspace';
import { RoutesSettings } from '../../admin/ai/RoutesSettings';
import { BudgetPanel, type AiQuote } from '../../budgets/BudgetPanel';
interface Work {
  workId: string;
  branchId: string;
  title: string;
}
interface Item {
  task_kind: string;
  job_id: string;
  state: string;
  decision: string;
  error_class: string | null;
  result: { actualMicros?: string } | null;
}
interface Compare {
  stale: boolean;
  reason: string | null;
  current: SnapshotNode[];
  proposal: SnapshotNode[] | null;
  decision: string;
}
const messages: Record<string, string> = {
  AI_PROVIDER_POLICY_DENIED: 'Маршрут запрещён политикой компании.',
  AI_BUDGET_LIMIT: 'Недостаточно свободного бюджета для максимальной суммы.',
  AI_QUOTE_EXPIRED: 'Срок расчёта истёк. Рассчитайте стоимость ещё раз.',
  AI_SOURCE_STALE_COMPARE_REQUIRED:
    'Источники изменились. Сравните текущий текст и создайте новое предложение.',
  AI_ACCEPT_COLLAB_BARRIER_REQUIRED:
    'Для открытого совместного документа требуется согласованный снимок. Применение остановлено.',
  NEW_DRAFT_REQUIRED: 'Создайте рабочий черновик перед применением.',
};
function reason(error: unknown) {
  const raw = String(error);
  return Object.entries(messages).find(([code]) => raw.includes(code))?.[1] ?? raw;
}
export function AiPanel({
  projectId,
  csrf,
  admin,
}: {
  projectId: string;
  csrf: string;
  admin: boolean;
}) {
  const base = `/v1/projects/${projectId}/ai`;
  const [routes, setRoutes] = useState<ModelRoute[]>([]),
    [allowed, setAllowed] = useState<string[]>([]),
    [works, setWorks] = useState<Work[]>([]),
    [workId, setWorkId] = useState(''),
    [nodes, setNodes] = useState<SnapshotNode[]>([]),
    [head, setHead] = useState(''),
    [nodeId, setNodeId] = useState(''),
    [routeId, setRouteId] = useState('text.rewrite-fake-1'),
    [quote, setQuote] = useState<AiQuote | null>(null),
    [account, setAccount] = useState<Parameters<typeof BudgetPanel>[0]['account']>(null),
    [items, setItems] = useState<Item[]>([]),
    [selection, setSelection] = useState(''),
    [compare, setCompare] = useState<Compare | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [limit, setLimit] = useState('1000000'),
    [retry, setRetry] = useState<{ id: string; quote: AiQuote } | null>(null);
  async function refresh() {
    const [settings, budget, jobs, documents] = await Promise.all([
      textRequest(base + '/settings', csrf),
      textRequest(base + '/budget', csrf),
      textRequest(base + '/jobs', csrf),
      textRequest(`/v1/projects/${projectId}/text-documents`, csrf),
    ]);
    setRoutes(settings.routes);
    setAllowed(settings.policy.allowedRoutes);
    setAccount(budget.account);
    setItems(jobs.items);
    setWorks(documents.items);
  }
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void run(refresh);
  }, [projectId]);
  async function choose(id: string) {
    setWorkId(id);
    setQuote(null);
    setNodeId('');
    setHead('');
    setNodes([]);
    const work = works.find((w) => w.workId === id);
    if (!work) return;
    const path = textBase({ projectId, ...work }),
      h = await textRequest(path + '/head', csrf);
    if (!h.head) throw new Error('Сохраните редакцию сценария перед запуском AI.');
    const revision = await textRequest(path + '/revisions/' + h.head, csrf);
    setHead(h.head);
    setNodes(revision.nodes);
    setNodeId(revision.nodes.find((n: SnapshotNode) => n.kind !== 'root')?.id ?? '');
  }
  return (
    <section aria-label={ui('ui.b7e844612c36')}>
      <h3>{ui('ui.a5fa3048e17e')}</h3>
      <p>{ui('ui.582fd7551b38')}</p>
      {error && <p role="alert">{error}</p>}
      <button disabled={busy} onClick={() => void run(refresh)}>
        {ui('ui.0499e2495c93')}
      </button>
      {admin && (
        <>
          <RoutesSettings
            routes={routes}
            allowed={allowed}
            onSave={(next) =>
              void run(async () => {
                await textRequest('/v1/ai/settings', csrf, { allowedRoutes: next });
                await refresh();
                setQuote(null);
              })
            }
          />
          <label>
            {ui('ui.205428e5d2da')}
            <input value={limit} onChange={(e) => setLimit(e.target.value)} inputMode="numeric" />
          </label>
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await textRequest(base + '/budget', csrf, { limitMicros: limit, currency: 'USD' });
                await refresh();
              })
            }
          >
            {ui('ui.afe6cd692771')}
          </button>
        </>
      )}
      <BudgetPanel account={account} quote={quote} />
      {retry && (
        <section aria-label={ui('ui.b134fbc465f9')}>
          <BudgetPanel account={account} quote={retry.quote} />
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await textRequest('/v1/ai/jobs/' + retry.id + '/retry-scenes', csrf, {
                  quoteId: retry.quote.id,
                });
                setRetry(null);
                await refresh();
              })
            }
          >
            {ui('ui.a0c288b9b5c4')}
          </button>
        </section>
      )}
      <fieldset disabled={busy}>
        <legend>{ui('ui.428ede0f1962')}</legend>
        <label>
          {ui('ui.e6ce54e08e28')}
          <select value={workId} onChange={(e) => void run(() => choose(e.target.value))}>
            <option value="">{ui('ui.3cb8ed05db9c')}</option>
            {works.map((w) => (
              <option key={w.branchId} value={w.workId}>
                {w.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          {ui('ui.079bd7480a9b')}
          <select
            value={nodeId}
            onChange={(e) => {
              setNodeId(e.target.value);
              setQuote(null);
            }}
          >
            {nodes
              .filter((n) => n.kind !== 'root')
              .map((n) => (
                <option key={n.id} value={n.id}>
                  {(n.text ?? 'Пустой блок').slice(0, 70)}
                </option>
              ))}
          </select>
        </label>
        <label>
          {ui('ui.9c2c7eeb439e')}
          <select
            value={routeId}
            onChange={(e) => {
              setRouteId(e.target.value);
              setQuote(null);
            }}
          >
            {routes
              .filter((r) => r.capability === 'text.rewrite')
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.model.id}
                  {allowed.includes(r.id) ? '' : ' · запрещён'}
                </option>
              ))}
          </select>
        </label>
        {!allowed.includes(routeId) && <p>{ui('ui.d6609f7ee054')}</p>}
        <button
          disabled={!head || !nodeId || !allowed.includes(routeId)}
          onClick={() =>
            void run(async () =>
              setQuote(
                await textRequest(base + '/quotes', csrf, {
                  routeId,
                  capability: 'text.rewrite',
                  maxUnits: 500,
                }),
              ),
            )
          }
        >
          {ui('ui.dfbd1fc7659e')}
        </button>
        <button
          disabled={!quote || !head || !allowed.includes(routeId)}
          onClick={() =>
            void run(async () => {
              const work = works.find((w) => w.workId === workId)!;
              await textRequest(
                base + '/jobs',
                csrf,
                {
                  workId,
                  branchId: work.branchId,
                  revisionId: head,
                  quoteId: quote!.id,
                  nodeId,
                },
                quote!.id,
              );
              setQuote(null);
              await refresh();
            })
          }
        >
          {ui('ui.ce76c852abf4')}
        </button>
      </fieldset>
      {items.map((item) => (
        <article key={item.job_id}>
          {item.task_kind === 'screenplay' &&
            item.state === 'failed' &&
            item.error_class === 'AI_OUTPUT_INVALID' && (
              <button
                disabled={busy}
                onClick={() =>
                  void run(async () =>
                    setRetry({
                      id: item.job_id,
                      quote: await textRequest(
                        '/v1/ai/jobs/' + item.job_id + '/retry-quote',
                        csrf,
                        {},
                      ),
                    }),
                  )
                }
              >
                {ui('ui.636ea8b41f52')}
              </button>
            )}
          <p>
            {ui('ui.ed3bd1f4603e')}
            {stateLabel(item.state)} · {item.decision}
            {item.result?.actualMicros && ` · фактически ${item.result.actualMicros} USD micros`}
          </p>
          {item.error_class && <p>{messages[item.error_class] ?? item.error_class}</p>}
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                setSelection(item.job_id);
                setCompare(await textRequest('/v1/ai/jobs/' + item.job_id + '/compare', csrf));
              })
            }
          >
            {ui('ui.c98394714d79')}
          </button>
        </article>
      ))}
      {compare && (
        <section aria-label={ui('ui.9ca0a7b5ae65')}>
          <h4>{ui('ui.2ca87cccbac5')}</h4>
          {compare.stale && <p role="status">{ui('ui.4e75da6405da')}</p>}
          <h5>{ui('ui.d2e97b52dfaf')}</h5>
          <pre>{compare.current.map((n) => n.text ?? '').join('\n')}</pre>
          <h5>{ui('ui.cae879b67e7b')}</h5>
          <pre>
            {compare.proposal?.map((n) => n.text ?? '').join('\n') ?? 'Результат ещё не готов'}
          </pre>
          <button
            disabled={busy || compare.stale || !compare.proposal || compare.decision !== 'pending'}
            onClick={() =>
              void run(async () => {
                await textRequest('/v1/ai/jobs/' + selection + '/decision', csrf, {
                  decision: 'accepted',
                });
                setCompare(null);
                await refresh();
              })
            }
          >
            {ui('ui.96093848ca35')}
          </button>
          <button
            disabled={busy || !compare.proposal || compare.decision !== 'pending'}
            onClick={() =>
              void run(async () => {
                await textRequest('/v1/ai/jobs/' + selection + '/decision', csrf, {
                  decision: 'rejected',
                });
                setCompare(null);
                await refresh();
              })
            }
          >
            {ui('ui.f377a23196ef')}
          </button>
        </section>
      )}
    </section>
  );
}
