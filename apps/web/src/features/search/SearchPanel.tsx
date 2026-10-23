import { RecordDetails } from '../releases/RecordDetails';
import { useState } from 'react';
import { textRequest } from '../collaboration/TextWorkspace';
interface Hit {
  projectId: string;
  workId: string;
  branchId: string;
  revisionId: string;
  nodeId: string;
  sourceHash: string;
  snippet: string;
  locale: string;
  state: string;
  kind: string;
}
export function SearchPanel({
  projectId,
  csrf,
  userId,
}: {
  projectId: string;
  csrf: string;
  userId: string;
}) {
  const [query, setQuery] = useState(''),
    [mode, setMode] = useState('text'),
    [locale, setLocale] = useState(''),
    [kind, setKind] = useState(''),
    [state, setState] = useState(''),
    [author, setAuthor] = useState(''),
    [after, setAfter] = useState(''),
    [before, setBefore] = useState(''),
    [offset, setOffset] = useState(0),
    [global, setGlobal] = useState(false),
    [items, setItems] = useState<Hit[]>([]),
    [total, setTotal] = useState(0),
    [message, setMessage] = useState(''),
    [source, setSource] = useState<unknown>(null),
    [report, setReport] = useState('tasks'),
    [rows, setRows] = useState<unknown[]>([]),
    [sourceId, setSourceId] = useState('');
  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch {
      setMessage('Не удалось выполнить действие. Проверьте доступ, параметры и состояние задания.');
    }
  };
  const filters = (page: number) => {
    const p = new URLSearchParams({ q: query, mode, offset: String(page), limit: '20' });
    for (const [k, v] of Object.entries({
      projectId: global ? '' : projectId,
      locale,
      kind,
      state,
      authorId: author,
      after,
      before,
    }))
      if (v) p.set(k, v);
    return p;
  };
  const search = async (page: number) => {
    const r = await textRequest('/v1/search?' + filters(page), csrf);
    setItems(r.items);
    setTotal(r.total);
    setOffset(page);
    setMessage(
      r.provider
        ? 'Семантический поиск: локальная LSA-модель, результаты требуют проверки источника'
        : 'Поиск выполнен',
    );
  };
  return (
    <section className="vega-tool-panel" aria-label="Поиск и отчёты" data-testid="search">
      <h2>Поиск и рабочие отчёты</h2>
      <label>
        Запрос
        <input value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <label>
        Режим
        <select value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="text">Текстовый</option>
          <option value="semantic">Семантический</option>
        </select>
      </label>
      <label>
        <input type="checkbox" checked={global} onChange={(e) => setGlobal(e.target.checked)} />
        Все доступные проекты
      </label>
      {(
        [
          ['Язык', locale, setLocale],
          ['Тип', kind, setKind],
          ['Состояние', state, setState],
          ['Автор', author, setAuthor],
          ['После даты', after, setAfter],
          ['До даты', before, setBefore],
        ] as const
      ).map(([label, value, set]) => (
        <label key={label}>
          {label}
          <input value={value} onChange={(e) => set(e.target.value)} />
        </label>
      ))}
      <button disabled={!query.trim()} onClick={() => void run(() => search(0))}>
        Найти
      </button>
      <button
        onClick={() =>
          void run(async () => {
            await textRequest('/v1/projects/' + projectId + '/search/rebuild', csrf, {});
            setMessage('Индекс проекта перестроен');
          })
        }
      >
        Перестроить индекс проекта
      </button>
      <p>Найдено: {total}</p>
      {items.map((hit) => (
        <article key={hit.revisionId + hit.nodeId}>
          <p>{hit.snippet}</p>
          <p>
            Версия: {hit.revisionId} · {hit.locale} · {hit.sourceHash}
          </p>
          <button
            onClick={() =>
              void run(async () => {
                const p = new URLSearchParams({
                  projectId: hit.projectId,
                  workId: hit.workId,
                  branchId: hit.branchId,
                  revisionId: hit.revisionId,
                  nodeId: hit.nodeId,
                });
                setSource(await textRequest('/v1/search/source?' + p, csrf));
              })
            }
          >
            Открыть точную версию
          </button>
          <button
            onClick={() =>
              void run(async () => {
                await textRequest('/v1/projects/' + hit.projectId + '/tasks', csrf, {
                  title: 'Проверить найденный фрагмент',
                  ownerId: userId,
                  priority: 'normal',
                  source: {
                    workId: hit.workId,
                    branchId: hit.branchId,
                    revisionId: hit.revisionId,
                    nodeId: hit.nodeId,
                  },
                });
                setMessage('Задача создана с привязкой к точной версии');
              })
            }
          >
            Создать задачу
          </button>
        </article>
      ))}
      <button
        disabled={offset === 0}
        onClick={() => void run(() => search(Math.max(0, offset - 20)))}
      >
        Назад
      </button>
      <button disabled={offset + 20 >= total} onClick={() => void run(() => search(offset + 20))}>
        Далее
      </button>
      {source !== null && <RecordDetails label="Точный источник" records={[source]} />}
      <label>
        Отчёт
        <select value={report} onChange={(e) => setReport(e.target.value)}>
          {Object.entries({
            tasks: 'Задачи',
            releases: 'Выпуски',
            costs: 'Расходы',
            continuity: 'Непротиворечивость',
            rights: 'Права и похожесть',
            impact: 'Влияние изменений',
            imports: 'Импорт',
            audit: 'Аудит',
          }).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <button
        onClick={() =>
          void run(async () =>
            setRows(
              (await textRequest('/v1/projects/' + projectId + '/reports/' + report, csrf)).items,
            ),
          )
        }
      >
        Открыть отчёт
      </button>
      <button
        onClick={() =>
          void run(async () => {
            const r = await textRequest(
                '/v1/projects/' + projectId + '/reports/' + report + '?format=csv',
                csrf,
              ),
              url = URL.createObjectURL(new Blob([r.csv], { type: 'text/csv;charset=utf-8' })),
              a = document.createElement('a');
            a.href = url;
            a.download = 'vega-report.csv';
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          })
        }
      >
        Скачать CSV
      </button>
      <div aria-label="Строки отчёта">
        {rows.map((row, index) => {
          const r = row as Record<string, unknown>,
            hasSource =
              typeof r.work_id === 'string' &&
              typeof r.source_branch_id === 'string' &&
              typeof r.source_revision_id === 'string' &&
              typeof r.source_node_id === 'string',
            ref = {
              workId: String(r.work_id),
              branchId: String(r.source_branch_id),
              revisionId: String(r.source_revision_id),
              nodeId: String(r.source_node_id),
            };
          return (
            <div key={String(r.id ?? index)}>
              <RecordDetails label="Запись отчёта" records={[row]} />
              {hasSource && (
                <>
                  <button
                    onClick={() =>
                      void run(async () =>
                        setSource(
                          await textRequest(
                            '/v1/search/source?' + new URLSearchParams({ projectId, ...ref }),
                            csrf,
                          ),
                        ),
                      )
                    }
                  >
                    Открыть источник отчёта
                  </button>
                  <button
                    onClick={() =>
                      void run(async () => {
                        await textRequest('/v1/projects/' + projectId + '/tasks', csrf, {
                          title: 'Проверить источник отчёта',
                          ownerId: userId,
                          priority: 'normal',
                          source: ref,
                        });
                        setMessage('Задача по отчёту создана');
                      })
                    }
                  >
                    Создать задачу по отчёту
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
      <label>
        Версия исходного изображения
        <input value={sourceId} onChange={(e) => setSourceId(e.target.value)} />
      </label>
      <button
        disabled={!sourceId}
        onClick={() =>
          void run(async () => {
            const r = await textRequest('/v1/projects/' + projectId + '/search/images', csrf, {
              sourceId,
            });
            setRows(r.items);
            setMessage(
              'Похожие внутренние ресурсы. Требуется сравнение человеком; результат не является юридическим заключением.',
            );
          })
        }
      >
        Найти похожие ресурсы
      </button>
      <p role="status">{message}</p>
    </section>
  );
}
