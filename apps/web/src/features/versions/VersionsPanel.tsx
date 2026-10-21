import { useEffect, useState } from 'react';
import { MergePanel } from './MergePanel';
import { textBase, textRequest, type TextScope } from '../collaboration/TextWorkspace';
interface Revision {
  id: string;
  hash: string;
  parents: string[];
  author_id: string | null;
  created_at: string;
}
interface Preview {
  target: { id: string; hash: string };
  head: string | null;
  work: { state: string; version: number };
  changes: { type: string; nodeId: string }[];
}
export function VersionsPanel({
  scope,
  csrf,
  sequence,
  documentId,
  epoch,
}: {
  scope: TextScope;
  csrf: string;
  sequence: () => number;
  documentId: string;
  epoch: string;
}) {
  const [items, setItems] = useState<Revision[]>([]),
    [selected, setSelected] = useState(''),
    [preview, setPreview] = useState<Preview | null>(null),
    [diff, setDiff] = useState<unknown>(null),
    [revision, setRevision] = useState<unknown>(null),
    [confirmed, setConfirmed] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [cursor, setCursor] = useState<string | null>(null);
  const path = textBase(scope),
    refresh = async (more = false) => {
      const r = await textRequest(
        path + '/history' + (more && cursor ? '?cursor=' + cursor : ''),
        csrf,
      );
      setItems((old) => (more ? [...old, ...r.items] : r.items));
      setCursor(r.nextCursor);
    },
    run = async (fn: () => Promise<unknown>) => {
      try {
        await fn();
        setError('');
      } catch (e) {
        setError(String(e));
      }
    };
  useEffect(() => {
    void run(() => refresh());
  }, [scope.workId]);
  return (
    <section aria-label="История редакций">
      <h4>Сохранённые редакции</h4>
      <p>
        Облачный autosave сохраняет рабочий документ. Именованная редакция создаётся отдельно на
        sequence.
      </p>
      <button
        disabled={!documentId}
        onClick={() =>
          void run(async () => {
            const h = await textRequest(path + '/head', csrf);
            const r = await textRequest(path + '/snapshot-barrier', csrf, {
              documentId,
              epoch,
              sequence: sequence(),
              expectedHead: h.head,
            });
            setMessage('Сохранена редакция ' + r.id + ' · ' + r.hash);
            await refresh();
          })
        }
      >
        Создать сохранённую редакцию
      </button>
      <button onClick={() => void run(() => refresh())}>Обновить историю</button>
      <ul>
        {items.map((r) => (
          <li key={r.id}>
            <button
              onClick={() => {
                setSelected(r.id);
                setRevision(null);
                setPreview(null);
                setConfirmed(false);
              }}
            >
              {r.id}
            </button>
            <p>
              SHA-256 {r.hash} · автор {r.author_id ?? 'не зафиксирован в старой версии'} ·{' '}
              {r.created_at}
            </p>
            <p>Parents: {r.parents.join(', ') || '—'}</p>
          </li>
        ))}
      </ul>
      {cursor && <button onClick={() => void run(() => refresh(true))}>Ещё редакции</button>}
      <p>Выбрана точная редакция: {selected || '—'}</p>
      <button
        disabled={!selected}
        onClick={() =>
          void run(async () =>
            setRevision(await textRequest(path + '/revisions/' + selected, csrf)),
          )
        }
      >
        Прочитать точную редакцию
      </button>
      {revision !== null && (
        <pre aria-label="Содержимое точной редакции">{JSON.stringify(revision, null, 2)}</pre>
      )}
      <button
        disabled={!selected}
        onClick={() =>
          void run(async () => {
            const h = await textRequest(path + '/head', csrf);
            setDiff(await textRequest(path + '/diff?from=' + selected + '&to=' + h.head, csrf));
          })
        }
      >
        Сравнить с HEAD
      </button>
      <pre aria-label="Типизированные изменения">{diff ? JSON.stringify(diff, null, 2) : ''}</pre>
      <button
        disabled={!selected}
        onClick={() =>
          void run(async () => {
            setPreview(await textRequest(path + '/restore-preview?revisionId=' + selected, csrf));
            setConfirmed(false);
          })
        }
      >
        Предпросмотр восстановления
      </button>
      {preview && (
        <>
          <p>
            Восстановить {preview.target.id} · hash {preview.target.hash}; новая revision, новая
            эпоха. Старые offline правки требуют переноса.
          </p>
          <pre aria-label="Изменения восстановления">
            {JSON.stringify(preview.changes, null, 2)}
          </pre>
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            Подтверждаю восстановление выбранной редакции
          </label>
          <button
            disabled={!confirmed}
            onClick={() =>
              void run(async () => {
                const r = await textRequest(path + '/restore-confirm', csrf, {
                  revisionId: preview.target.id,
                  expectedHead: preview.head,
                  expectedVersion: preview.work.version,
                });
                setMessage(
                  'Создана новая редакция ' + r.id + '. Откройте документ заново для новой эпохи.',
                );
                setPreview(null);
                await refresh();
              })
            }
          >
            Восстановить выбранную редакцию
          </button>
          <button
            onClick={() =>
              void run(async () => {
                const data = await textRequest(path + '/revisions/' + selected, csrf);
                const state = preview.work.state;
                await textRequest(path + '/lifecycle', csrf, {
                  to: state === 'working' ? 'editing' : 'approved',
                  expectedVersion: preview.work.version,
                  revisionId: selected,
                  hash: data.hash,
                  reason: 'Решение по точной выбранной редакции',
                });
                setMessage(
                  state === 'working'
                    ? 'Передано в редактирование. Обновите preview для approval.'
                    : 'Утверждён точный hash ' + data.hash,
                );
              })
            }
          >
            Применить решение к точной версии
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
      {documentId && <MergePanel scope={scope} csrf={csrf} />}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
