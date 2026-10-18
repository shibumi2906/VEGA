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
      setError(String(e));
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
    <section aria-label="Обсуждения">
      <h4>Обсуждения и предложения</h4>
      <button onClick={() => void run(refresh)}>Обновить обсуждения</button>
      <label>
        Узел комментария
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
        Начало диапазона
        <input
          type="number"
          min="0"
          value={start}
          onChange={(e) => setStart(Number(e.target.value))}
        />
      </label>
      <label>
        Конец диапазона
        <input type="number" min="0" value={end} onChange={(e) => setEnd(Number(e.target.value))} />
      </label>
      <label>
        Комментарий
        <textarea value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      <label>
        Упоминания (UUID через запятую)
        <input value={mentions} onChange={(e) => setMentions(e.target.value)} />
      </label>
      <label>
        Вложения (версии ресурсов)
        <input value={attachments} onChange={(e) => setAttachments(e.target.value)} />
      </label>
      <label>
        <input
          type="checkbox"
          checked={isSuggestion}
          onChange={(e) => setIsSuggestion(e.target.checked)}
        />
        Предложить замену
      </label>
      {isSuggestion && (
        <label>
          Предложение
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
        Добавить комментарий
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
              Создать задачу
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
              Ответить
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
                Замена: {t.suggestion} · {t.suggestion_state}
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
                  Принять предложение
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
                  Отклонить предложение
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
