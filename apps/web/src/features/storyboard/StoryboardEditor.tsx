import { useState, useEffect } from 'react';
import type { StoryboardDocument, BoardPanel } from '@vega/domain';
import { textRequest } from '../collaboration/TextWorkspace';
import { StudioExports } from '../jobs/StudioExports';
import { AssetPreview } from '../visual/AssetPreview';
export function StoryboardEditor({ projectId, csrf }: { projectId: string; csrf: string }) {
  const base = `/v1/projects/${projectId}/storyboards`,
    [items, setItems] = useState<{ id: string; title: string; version: number }[]>([]),
    [document, setDocument] = useState<StoryboardDocument>({
      schemaVersion: 1,
      title: 'Storyboard',
      panels: [],
    }),
    [row, setRow] = useState<{ id: string; document_id: string; version: number } | null>(null),
    [report, setReport] = useState(''),
    [source, setSource] = useState(''),
    [message, setMessage] = useState('');
  const [images, setImages] = useState<Record<string, string>>({});
  async function run(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      setMessage(String(e));
    }
  }
  async function refresh() {
    setItems((await textRequest(base, csrf)).items);
  }
  useEffect(() => {
    void run(refresh);
  }, [projectId, csrf]);
  function change(index: number, key: keyof BoardPanel, value: unknown) {
    const d = structuredClone(document);
    Object.assign(d.panels[index]!, { [key]: value });
    setDocument(d);
  }
  return (
    <section className="vega-studio" aria-label="Раскадровка">
      <h2>Раскадровка</h2>
      {row && (
        <StudioExports
          base={base}
          sourceId={row.id}
          csrf={csrf}
          formats={['pdf', 'csv', 'json', 'editable']}
        />
      )}
      <button
        onClick={() => {
          setRow(null);
          setDocument({ schemaVersion: 1, title: 'Storyboard', panels: [] });
        }}
      >
        Новая раскадровка
      </button>
      <select
        aria-label="Storyboard revision"
        value={row?.id ?? ''}
        onChange={(e) =>
          void run(async () => {
            const r = await textRequest(base + '/' + e.target.value, csrf);
            setRow(r);
            setImages(r.images);
            setDocument(r.document);
            setReport(JSON.stringify({ stale: r.stale, coverage: r.coverage }, null, 2));
          })
        }
      >
        <option value="">Открыть</option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.title} v{i.version}
          </option>
        ))}
      </select>
      <label>
        Название раскадровки
        <input
          value={document.title}
          onChange={(e) => setDocument({ ...document, title: e.target.value })}
        />
      </label>
      <label>
        Exact director shot reference JSON
        <textarea
          value={source}
          onChange={(e) => setSource(e.target.value)}
          placeholder='{"kind":"director","projectId":"…","workId":"…","branchId":"…","revisionId":"…","fragmentId":"…"}'
        />
      </label>
      <button
        onClick={() =>
          void run(async () => {
            setDocument({
              ...document,
              panels: [
                ...document.panels,
                {
                  id: crypto.randomUUID(),
                  source: JSON.parse(source),
                  description: '',
                  camera: '',
                  durationMs: 1000,
                  location: '',
                  characters: [],
                  vfx: '',
                  imageVersionId: null,
                  notes: '',
                },
              ],
            });
          })
        }
      >
        Добавить кадр
      </button>
      <table>
        <caption>Shot list — тот же порядок, что на карточках</caption>
        <thead>
          <tr>
            <th>№</th>
            <th>Описание</th>
            <th>Камера</th>
            <th>Длительность ms</th>
            <th>Изображение asset version ID</th>
            <th>Порядок</th>
          </tr>
        </thead>
        <tbody>
          {document.panels.map((p, i) => (
            <tr key={p.id}>
              <td>{i + 1}</td>
              <td>
                <textarea
                  aria-label={`Description ${i + 1}`}
                  value={p.description}
                  onChange={(e) => change(i, 'description', e.target.value)}
                />
              </td>
              <td>
                <input
                  aria-label={`Camera ${i + 1}`}
                  value={p.camera}
                  onChange={(e) => change(i, 'camera', e.target.value)}
                />
              </td>
              <td>
                <input
                  aria-label={`Duration ${i + 1}`}
                  type="number"
                  value={p.durationMs}
                  onChange={(e) => change(i, 'durationMs', Number(e.target.value))}
                />
              </td>
              <td>
                <input
                  aria-label={`Image ${i + 1}`}
                  value={p.imageVersionId ?? ''}
                  onChange={(e) => change(i, 'imageVersionId', e.target.value || null)}
                />
              </td>
              <td>
                <button
                  disabled={!i}
                  onClick={() => {
                    const d = structuredClone(document);
                    [d.panels[i - 1], d.panels[i]] = [d.panels[i]!, d.panels[i - 1]!];
                    setDocument(d);
                  }}
                >
                  Выше
                </button>
                <button
                  onClick={() =>
                    setDocument({
                      ...document,
                      panels: document.panels.filter((x) => x.id !== p.id),
                    })
                  }
                >
                  Удалить
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {document.panels.map((p, i) => (
        <article key={p.id} aria-label={`Panel ${i + 1}`}>
          {p.imageVersionId && images[p.imageVersionId] ? (
            <AssetPreview
              uploadId={images[p.imageVersionId]!}
              alt={'Storyboard panel ' + (i + 1)}
            />
          ) : (
            <p>Placeholder image — not final animation</p>
          )}
          <h3>
            {i + 1}. {p.description || 'Placeholder image'}
          </h3>
          <p>
            {p.camera} / {p.durationMs} ms
          </p>
          {(['location', 'vfx', 'notes'] as const).map((k) => (
            <label key={k}>
              {k}
              <input value={p[k]} onChange={(e) => change(i, k, e.target.value)} />
            </label>
          ))}
          <label>
            Characters
            <input
              value={p.characters.join(',')}
              onChange={(e) => change(i, 'characters', e.target.value.split(',').filter(Boolean))}
            />
          </label>
          <small>
            {p.source.revisionId} / {p.source.fragmentId}
          </small>
        </article>
      ))}
      <button
        onClick={() =>
          void run(async () => {
            const saved = await textRequest(base, csrf, {
              document,
              expectedVersion: row?.version ?? 0,
              ...(row ? { documentId: row.document_id } : {}),
            });
            const r = await textRequest(base + '/' + saved.id, csrf);
            setRow(r);
            setImages(r.images);
            setReport(JSON.stringify({ stale: r.stale, coverage: r.coverage }, null, 2));
            await refresh();
            setMessage('Storyboard saved');
          })
        }
      >
        Сохранить раскадровку
      </button>
      <pre aria-label="Storyboard coverage and stale">{report}</pre>
      <p role="status">{message}</p>
    </section>
  );
}
