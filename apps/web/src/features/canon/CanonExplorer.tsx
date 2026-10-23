import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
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
      setError(operatorError(e));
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
    <section aria-label={ui('ui.9d354cc5a24c')}>
      <h3>{ui('ui.9d354cc5a24c')}</h3>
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
          {ui('ui.f6cb4c3e19fa')}
        </button>
      ) : (
        <>
          <label>
            {ui('ui.5bb218f45984')}
            <select value={left} onChange={(e) => void run(() => load(e.target.value))}>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {ui('ui.d3a521bfcc01')}
            <select value={right} onChange={(e) => setRight(e.target.value)}>
              <option value="">{ui('ui.6a323db2ae5b')}</option>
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
            {ui('ui.d599eb1c0ef6')}
          </button>
          <label>
            {ui('ui.fd950b329b04')}
            <input value={filter} onChange={(e) => setFilter(e.target.value)} />
          </label>
          <Relations rows={relations} filter={filter} />
          {cursors.relations && (
            <button onClick={() => void run(() => page(left, 'relations', cursors.relations!))}>
              {ui('ui.19a49fa63bf4')}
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
              {ui('ui.688b05bc9266')}
            </button>
          )}
          <h4>{ui('ui.8d709ca3dd1a')}</h4>
          {truncated && <p role="status">{ui('ui.01c0c64d73fc')}</p>}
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
                    {ui('ui.c759b93d6794')}
                  </button>
                  <h5>{issue.type}</h5>
                  <p>
                    {ui('ui.9f61809294c6')}
                    {issue.characterId ?? '—'}
                    {ui('ui.86b9d968310a')}
                    {issue.factId ?? '—'}
                    {ui('ui.7228f2ff25b3')} {issue.scenes.join(', ')}
                  </p>
                  <button
                    onClick={() =>
                      void run(async () => setDetail(await api('/versions/' + issue.left)))
                    }
                  >
                    {ui('ui.26c86bcc1dc3')}
                  </button>
                  <button
                    onClick={() =>
                      void run(async () => setDetail(await api('/versions/' + issue.right)))
                    }
                  >
                    {ui('ui.c27ccb60725e')}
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
        <pre aria-label={ui('ui.a34481a30237')}>{JSON.stringify(detail, null, 2)}</pre>
      )}
    </section>
  );
}
