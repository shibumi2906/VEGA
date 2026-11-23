import { NativeRefinementPanel } from '../projects/NativeRefinementPanel';
import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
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
  currentDocument,
}: {
  scope: TextScope;
  csrf: string;
  sequence: () => number;
  documentId: string;
  epoch: string;
  currentDocument?: unknown;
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
        setError(operatorError(e));
      }
    };
  useEffect(() => {
    void run(() => refresh());
  }, [scope.workId]);
  return (
    <section aria-label={ui('ui.ea4bd3208fa4')}>
      <h4>{ui('ui.cd90bb41ab5c')}</h4>
      <p>{ui('ui.a6af098e72c6')}</p>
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
            setMessage(ui('ui.0501132b323b') + r.id + ' · ' + r.hash);
            await refresh();
          })
        }
      >
        {ui('ui.c9a979bd8524')}
      </button>
      <button onClick={() => void run(() => refresh())}>{ui('ui.68ddc9e7afe4')}</button>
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
              {ui('ui.a8441e012daa')}
              {r.hash}
              {ui('ui.f9c9b03466b9')}
              {r.author_id ?? 'не зафиксирован в старой версии'} · {r.created_at}
            </p>
            <p>
              {ui('ui.d22c5598e9db')}
              {r.parents.join(', ') || '—'}
            </p>
          </li>
        ))}
      </ul>
      {cursor && (
        <button onClick={() => void run(() => refresh(true))}>{ui('ui.17d431b1a3f5')}</button>
      )}
      <p>
        {ui('ui.90064a0bb238')}
        {selected || '—'}
      </p>
      <button
        disabled={!selected}
        onClick={() =>
          void run(async () =>
            setRevision(await textRequest(path + '/revisions/' + selected, csrf)),
          )
        }
      >
        {ui('ui.7a839e9d9eda')}
      </button>
      {revision !== null && (
        <pre aria-label={ui('ui.e8ffde1bda3d')}>{JSON.stringify(revision, null, 2)}</pre>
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
        {ui('ui.3ba93596ef71')}
      </button>
      <pre aria-label={ui('ui.b8310f850981')}>{diff ? JSON.stringify(diff, null, 2) : ''}</pre>
      <button
        disabled={!selected}
        onClick={() =>
          void run(async () => {
            setPreview(await textRequest(path + '/restore-preview?revisionId=' + selected, csrf));
            setConfirmed(false);
          })
        }
      >
        {ui('ui.0bcfde681128')}
      </button>
      {preview && (
        <>
          <p>
            {ui('ui.68e029677114')}
            {preview.target.id}
            {ui('ui.edf714669c17')}
            {preview.target.hash}
            {ui('ui.ad6e42fe1f9e')}
          </p>
          <pre aria-label={ui('ui.40f05b64c9fd')}>{JSON.stringify(preview.changes, null, 2)}</pre>
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            {ui('ui.267a8899d611')}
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
                setMessage(ui('ui.75a473397b6f') + r.id + ui('ui.b66a781a6932'));
                setPreview(null);
                await refresh();
              })
            }
          >
            {ui('ui.d0497af2870a')}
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
                  state === ui('ui.dd5ace9e018d')
                    ? ui('ui.5b61137cbdeb')
                    : ui('ui.01949a8039f8') + data.hash,
                );
              })
            }
          >
            {ui('ui.c9efaa8057fe')}
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
      {documentId && <MergePanel scope={scope} csrf={csrf} />}
      {error && <p role="alert">{error}</p>}
      {(selected || items[0]?.id) && (
        <NativeRefinementPanel
          key={scope.branchId}
          currentDocument={currentDocument}
          projectId={scope.projectId}
          csrf={csrf}
          sourceRef={{
            kind: 'screenplay',
            id: selected || items[0]!.id,
            workId: scope.workId,
            branchId: scope.branchId,
          }}
          onSaved={async (ref) => {
            setSelected(ref.id);
            setRevision(null);
            setPreview(null);
            setConfirmed(false);
            await refresh();
          }}
        />
      )}
    </section>
  );
}
