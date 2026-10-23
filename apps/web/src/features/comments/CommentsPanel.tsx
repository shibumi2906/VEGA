import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
import { useEffect, useState } from 'react';
import {
  textBase,
  textRequest,
  type TextScope,
  type OpenDocument,
} from '../collaboration/TextWorkspace';
interface Thread {
  id: string;
  node_id: string;
  fallback: string;
  version: number;
  status: string;
  suggestion: string | null;
  suggestion_state: string;
  anchor: { status: string };
  replies: { id: string; body: string; author_id: string }[];
}
export function CommentsPanel({
  scope,
  document,
  csrf,
}: {
  scope: TextScope;
  document: OpenDocument;
  csrf: string;
}) {
  const [items, setItems] = useState<Thread[]>([]),
    [nodeId, setNodeId] = useState(document.nodes.find((n) => n.kind !== 'root')?.id ?? ''),
    [start, setStart] = useState(0),
    [end, setEnd] = useState(0),
    [body, setBody] = useState(''),
    [suggestion, setSuggestion] = useState(''),
    [isSuggestion, setIsSuggestion] = useState(false),
    [mentions, setMentions] = useState(''),
    [attachments, setAttachments] = useState(''),
    [error, setError] = useState('');
  const path = textBase(scope) + '/comments';
  const refresh = async () => setItems((await textRequest(path, csrf)).items);
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await refresh();
      setError('');
    } catch (e) {
      setError(operatorError(e));
    }
  };
  useEffect(() => {
    void run(refresh);
  }, [document.id]);
  const references = () => ({
    mentions: mentions
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
    attachments: attachments
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
  });
  return (
    <section aria-label={ui('ui.d23e4a035208')}>
      <h4>{ui('ui.ce68a93898c7')}</h4>
      <button onClick={() => void run(refresh)}>{ui('ui.bade920cd228')}</button>
      <label>
        {ui('ui.381a44f21df3')}
        <select value={nodeId} onChange={(e) => setNodeId(e.target.value)}>
          {document.nodes
            .filter((n) => n.kind !== 'root')
            .map((n) => (
              <option key={n.id} value={n.id}>
                {String(n.data.type ?? n.kind)} · {n.text?.slice(0, 40)}
              </option>
            ))}
        </select>
      </label>
      <label>
        {ui('ui.c40ba8ab2386')}
        <input
          type="number"
          min="0"
          value={start}
          onChange={(e) => setStart(Number(e.target.value))}
        />
      </label>
      <label>
        {ui('ui.4d080853dafb')}
        <input type="number" min="0" value={end} onChange={(e) => setEnd(Number(e.target.value))} />
      </label>
      <label>
        {ui('ui.d89b31028652')}
        <textarea value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      <label>
        {ui('ui.ec2f5454c4eb')}
        <input value={mentions} onChange={(e) => setMentions(e.target.value)} />
      </label>
      <label>
        {ui('ui.92c14d4b3d4a')}
        <input value={attachments} onChange={(e) => setAttachments(e.target.value)} />
      </label>
      <label>
        <input
          type="checkbox"
          checked={isSuggestion}
          onChange={(e) => setIsSuggestion(e.target.checked)}
        />
        {ui('ui.f9f3c3ea82e3')}
      </label>
      {isSuggestion && (
        <label>
          {ui('ui.c89eba90f1d8')}
          <textarea value={suggestion} onChange={(e) => setSuggestion(e.target.value)} />
        </label>
      )}
      <button
        onClick={() =>
          void run(async () => {
            const h = await textRequest(textBase(scope) + '/head', csrf);
            await textRequest(path, csrf, {
              documentId: document.id,
              epoch: document.epoch,
              revisionId: h.head,
              nodeId,
              start,
              end,
              body,
              ...references(),
              ...(isSuggestion ? { suggestion } : {}),
            });
            setBody('');
          })
        }
      >
        {ui('ui.d8ab525c4bcc')}
      </button>
      <ul>
        {items.map((t) => (
          <li key={t.id}>
            <button
              onClick={() =>
                window.dispatchEvent(
                  new CustomEvent('vega-task-source', {
                    detail: {
                      projectId: scope.projectId,
                      source: { threadId: t.id, workId: scope.workId },
                    },
                  }),
                )
              }
            >
              {ui('ui.c759b93d6794')}
            </button>
            <p>
              {t.anchor.status === 'active' ? 'Текущий якорь' : 'Исторический якорь'} · {t.fallback}{' '}
              · {t.status}
            </p>
            {t.replies.map((r) => (
              <p key={r.id}>
                {r.body} — {r.author_id}
              </p>
            ))}
            <button
              onClick={() =>
                void run(() =>
                  textRequest(path + '/' + t.id + '/replies', csrf, { body, ...references() }),
                )
              }
            >
              {ui('ui.b9af23eeff5d')}
            </button>
            <button
              onClick={() =>
                void run(() =>
                  textRequest(path + '/' + t.id + '/decision', csrf, {
                    expectedVersion: t.version,
                    action: t.status === 'open' ? 'resolve' : 'reopen',
                  }),
                )
              }
            >
              {t.status === 'open' ? 'Закрыть обсуждение' : 'Открыть обсуждение'}
            </button>
            {t.suggestion !== null && (
              <p>
                {ui('ui.9528af9527d2')}
                {t.suggestion} · {t.suggestion_state}
              </p>
            )}
            {t.suggestion_state === 'pending' && (
              <>
                <button
                  onClick={() =>
                    void run(() =>
                      textRequest(path + '/' + t.id + '/decision', csrf, {
                        expectedVersion: t.version,
                        action: 'accept',
                      }),
                    )
                  }
                >
                  {ui('ui.ad8b241ae6ed')}
                </button>
                <button
                  onClick={() =>
                    void run(() =>
                      textRequest(path + '/' + t.id + '/decision', csrf, {
                        expectedVersion: t.version,
                        action: 'reject',
                      }),
                    )
                  }
                >
                  {ui('ui.f377a23196ef')}
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
