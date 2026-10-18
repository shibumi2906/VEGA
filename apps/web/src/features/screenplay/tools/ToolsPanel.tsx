import { useState } from 'react';
import {
  textBase,
  textRequest,
  type TextScope,
  type OpenDocument,
} from '../../collaboration/TextWorkspace';
export function ToolsPanel({
  scope,
  document,
  csrf,
}: {
  scope: TextScope;
  document: OpenDocument;
  csrf: string;
}) {
  const [query, setQuery] = useState(''),
    [replacement, setReplacement] = useState(''),
    [blockType, setBlockType] = useState(''),
    [preview, setPreview] = useState<{
      matches: number;
      blocks: number;
      hash: string;
      sequence: number;
      items: { nodeId: string; before: string; after: string }[];
    } | null>(null),
    [report, setReport] = useState<unknown>(null),
    [error, setError] = useState('');
  const path = textBase(scope),
    input = {
      documentId: document.id,
      epoch: document.epoch,
      query,
      replacement,
      ...(blockType ? { blockType } : {}),
    },
    run = async (fn: () => Promise<unknown>) => {
      try {
        await fn();
        setError('');
      } catch (e) {
        setError(String(e));
      }
    };
  return (
    <section aria-label="Поиск и отчёты">
      <h4>Поиск, замена и отчёты</h4>
      <label>
        Найти
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPreview(null);
          }}
        />
      </label>
      <label>
        Заменить на
        <input
          value={replacement}
          onChange={(e) => {
            setReplacement(e.target.value);
            setPreview(null);
          }}
        />
      </label>
      <label>
        Фильтр типа
        <input
          value={blockType}
          onChange={(e) => {
            setBlockType(e.target.value);
            setPreview(null);
          }}
          placeholder="dialogue / action"
        />
      </label>
      <button
        onClick={() =>
          void run(async () =>
            setPreview(await textRequest(path + '/replace-preview', csrf, input)),
          )
        }
      >
        Предпросмотр замены
      </button>
      {preview && (
        <>
          <p>
            {preview.matches} совпадений в {preview.blocks} блоках. Изменится только рабочий
            документ.
          </p>
          <ul>
            {preview.items.map((i) => (
              <li key={i.nodeId}>
                <del>{i.before}</del>
                <ins>{i.after}</ins>
              </li>
            ))}
          </ul>
          <button
            onClick={() =>
              void run(async () => {
                await textRequest(path + '/replace', csrf, {
                  ...input,
                  sequence: preview.sequence,
                  previewHash: preview.hash,
                });
                setPreview(null);
              })
            }
          >
            Применить показанные замены
          </button>
        </>
      )}
      <button
        onClick={() =>
          void run(async () => {
            const head = await textRequest(path + '/head', csrf);
            setReport(await textRequest(path + '/screenplay-report?revisionId=' + head.head, csrf));
          })
        }
      >
        Отчёт сохранённой редакции
      </button>
      {report !== null && <pre aria-label="Сценарный отчёт">{JSON.stringify(report, null, 2)}</pre>}
      {error && <p role="alert">{error}</p>}
      <p>Print-профиль исключает личные заметки. Длительность — оценка речи 150 слов/мин.</p>
    </section>
  );
}
