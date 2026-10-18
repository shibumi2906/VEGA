import { useState } from 'react';
import type { RelationRow } from '@vega/ui';
import { Relations } from './graph/Relations';
import { Timeline, type TimelineRow } from './timeline/Timeline';
interface Issue {
  type: string;
  left: string;
  right: string;
  sources: unknown[];
  scenes: string[];
  characterId?: string;
  factId?: string;
}
export function CanonExplorer({ projectId, csrf }: { projectId: string; csrf: string }) {
  const [open, setOpen] = useState(false),
    [branches, setBranches] = useState<{ id: string; name: string }[]>([]),
    [left, setLeft] = useState(''),
    [right, setRight] = useState(''),
    [relations, setRelations] = useState<RelationRow[]>([]),
    [events, setEvents] = useState<TimelineRow[]>([]),
    [issues, setIssues] = useState<Issue[]>([]),
    [checkId, setCheckId] = useState(''),
    [truncated, setTruncated] = useState(false),
    [filter, setFilter] = useState(''),
    [detail, setDetail] = useState<unknown>(null),
    [error, setError] = useState(''),
    [cursors, setCursors] = useState<{ relations: string | null; events: string | null }>({
      relations: null,
      events: null,
    });
  const base = '/v1/projects/' + projectId + '/canon';
  async function api(path: string, body?: unknown, version?: number) {
    const r = await fetch(base + path, {
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrf,
        ...(version === undefined ? {} : { 'if-match': '"v' + version + '"' }),
      },
    });
    if (!r.ok) throw new Error('Канон: ' + r.status);
    return r.json();
  }
  async function run(fn: () => Promise<void>) {
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(String(e));
    }
  }
  async function page(branchId: string, kind: 'relations' | 'events', cursor?: string) {
    const r = (await api(
      '/page?branchId=' + branchId + '&kind=' + kind + (cursor ? '&cursor=' + cursor : ''),
    )) as { items: RelationRow[] | TimelineRow[]; nextCursor: string | null };
    if (kind === 'relations')
      setRelations((old) =>
        cursor ? [...old, ...(r.items as RelationRow[])] : (r.items as RelationRow[]),
      );
    else
      setEvents((old) =>
        cursor ? [...old, ...(r.items as TimelineRow[])] : (r.items as TimelineRow[]),
      );
    setCursors((old) => ({ ...old, [kind]: r.nextCursor }));
  }
  async function load(branchId: string) {
    setLeft(branchId);
    await Promise.all([page(branchId, 'relations'), page(branchId, 'events')]);
    const r = (await api('/check', { branchId })) as {
      id: string;
      issues: Issue[];
      truncated: boolean;
    };
    setIssues(r.issues);
    setCheckId(r.id);
    setTruncated(r.truncated);
  }
  return (
    <section aria-label="Граф и хронология">
      <h3>Граф и хронология</h3>
      {!open ? (
        <button
          onClick={() =>
            void run(async () => {
              const data = (await api('')) as { branches: typeof branches };
              setBranches(data.branches);
              setOpen(true);
              if (data.branches[0]) await load(data.branches[0].id);
            })
          }
        >
          Открыть граф и хронологию
        </button>
      ) : (
        <>
          <label>
            Основная ветка графа
            <select value={left} onChange={(e) => void run(() => load(e.target.value))}>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Ветка для сравнения
            <select value={right} onChange={(e) => setRight(e.target.value)}>
              <option value="">Выберите</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={!left || !right}
            onClick={() =>
              void run(async () =>
                setDetail(await api('/compare?left=' + left + '&right=' + right)),
              )
            }
          >
            Сравнить ветки
          </button>
          <label>
            Фильтр отношений
            <input value={filter} onChange={(e) => setFilter(e.target.value)} />
          </label>
          <Relations rows={relations} filter={filter} />
          {cursors.relations && (
            <button onClick={() => void run(() => page(left, 'relations', cursors.relations!))}>
              Ещё связи
            </button>
          )}
          <Timeline
            events={events}
            onMove={async (e, time) =>
              run(async () => {
                await api(
                  '/events',
                  {
                    branchId: left,
                    eventId: e.event_id,
                    expectedVersion: e.version,
                    label: e.label,
                    kind: e.kind,
                    time: { ...e.story_time, from: time },
                    ...(e.entity_version_id ? { entityVersionId: e.entity_version_id } : {}),
                    ...(e.expected_age !== null ? { expectedAge: Number(e.expected_age) } : {}),
                    ...(e.node_id
                      ? {
                          scene: {
                            workId: e.work_id,
                            revisionId: e.revision_id,
                            nodeId: e.node_id,
                          },
                        }
                      : {}),
                  },
                  e.version,
                );
                await load(left);
              })
            }
          />
          {cursors.events && (
            <button onClick={() => void run(() => page(left, 'events', cursors.events!))}>
              Ещё события
            </button>
          )}
          <h4>Проверка непрерывности</h4>
          {truncated && (
            <p role="status">
              Показаны первые 200 проблем. Уточните ветку и исправьте их перед утверждением.
            </p>
          )}
          <ul>
            {issues.map((issue, i) => (
              <li key={i}>
                <article aria-label={'Конфликт ' + issue.type}>
                  <button
                    onClick={() =>
                      window.dispatchEvent(
                        new CustomEvent('vega-task-source', {
                          detail: { projectId, source: { checkId, issueIndex: i } },
                        }),
                      )
                    }
                  >
                    Создать задачу
                  </button>
                  <h5>{issue.type}</h5>
                  <p>
                    Персонаж: {issue.characterId ?? '—'} · Факт: {issue.factId ?? '—'} · Сцены:{' '}
                    {issue.scenes.join(', ')}
                  </p>
                  <button
                    onClick={() =>
                      void run(async () => setDetail(await api('/versions/' + issue.left)))
                    }
                  >
                    Открыть первый источник
                  </button>
                  <button
                    onClick={() =>
                      void run(async () => setDetail(await api('/versions/' + issue.right)))
                    }
                  >
                    Открыть второй источник
                  </button>
                  <p>{JSON.stringify(issue.sources)}</p>
                </article>
              </li>
            ))}
          </ul>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {detail != null && (
        <pre aria-label="Источник и версия">{JSON.stringify(detail, null, 2)}</pre>
      )}
    </section>
  );
}
