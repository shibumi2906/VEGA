import { NativeRefinementPanel } from '../projects/NativeRefinementPanel';
import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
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
      setMessage(operatorError(e));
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
    <section className="vega-studio" aria-label={ui('ui.0a49510e641c')}>
      <h2>{ui('ui.0a49510e641c')}</h2>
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
        {ui('ui.9fd322fb60ce')}
      </button>
      <select
        aria-label={ui('ui.f1067dc087b3')}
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
        <option value="">{ui('ui.ea1f40824607')}</option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.title}
            {ui('ui.e40f814f7ee9')}
            {i.version}
          </option>
        ))}
      </select>
      <label>
        {ui('ui.4055931b9ae1')}
        <input
          value={document.title}
          onChange={(e) => setDocument({ ...document, title: e.target.value })}
        />
      </label>
      <label>
        {ui('ui.d4616a82484a')}
        <textarea
          value={source}
          onChange={(e) => setSource(e.target.value)}
          placeholder={ui('ui.2a1bfdb1af9c')}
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
        {ui('ui.cabb458f33df')}
      </button>
      <table>
        <caption>{ui('ui.47aeb5902334')}</caption>
        <thead>
          <tr>
            <th>№</th>
            <th>{ui('ui.b3680f2cba5f')}</th>
            <th>{ui('ui.ac9b1450af7a')}</th>
            <th>{ui('ui.228a81926a25')}</th>
            <th>{ui('ui.aab8f7bcfd5b')}</th>
            <th>{ui('ui.f7ca1ccfc66b')}</th>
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
                  {ui('ui.357ccc3e75b9')}
                </button>
                <button
                  onClick={() =>
                    setDocument({
                      ...document,
                      panels: document.panels.filter((x) => x.id !== p.id),
                    })
                  }
                >
                  {ui('ui.be99b1361201')}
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
            <p>{ui('ui.61aabb9136f4')}</p>
          )}
          <h3>
            {i + 1}. {p.description || 'Placeholder image'}
          </h3>
          <p>
            {p.camera} / {p.durationMs}
            {ui('ui.20249a0dcc95')}
          </p>
          {(['location', 'vfx', 'notes'] as const).map((k) => (
            <label key={k}>
              {k}
              <input value={p[k]} onChange={(e) => change(i, k, e.target.value)} />
            </label>
          ))}
          <label>
            {ui('ui.6fac39e2845b')}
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
            setMessage(ui('ui.20cd9c41ef17'));
          })
        }
      >
        {ui('ui.da6b9e1448f8')}
      </button>
      <pre aria-label={ui('ui.27d33c875f78')}>{report}</pre>
      <p role="status">{message}</p>
      {row && (
        <NativeRefinementPanel
          key={row.document_id}
          projectId={projectId}
          csrf={csrf}
          sourceRef={{ kind: 'storyboard', id: row.id }}
          currentDocument={document}
          onSaved={async (ref) => {
            const r = await textRequest(base + '/' + ref.id, csrf);
            setRow(r);
            setDocument(r.document);
            setImages(r.images);
            setReport(JSON.stringify({ stale: r.stale, coverage: r.coverage }, null, 2));
            await refresh();
          }}
        />
      )}
    </section>
  );
}
