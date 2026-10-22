import { LetteringEditor, type TextLayer } from '../lettering/LetteringEditor';
import { useEffect, useState } from 'react';
import { textRequest } from '../../collaboration/TextWorkspace';
type Panel = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  order: number;
  notes: string;
};
type Container = {
  id: string;
  width: number;
  height: number;
  safe: number;
  panels: Panel[];
  gapAfter?: number;
};
type Layer = {
  id: string;
  panelId: string;
  assetVersionId: string;
  bibleVersionId: string;
  opacity: number;
};
type Document = {
  schemaVersion: 1;
  title: string;
  format: 'comic' | 'manhwa';
  direction: 'ltr' | 'rtl' | 'vertical';
  series: { id: string; title: string };
  issues: {
    id: string;
    title: string;
    chapters: {
      id: string;
      title: string;
      pages: Container[];
      chunks: Container[];
      spreads: { id: string; pageIds: [string, string] }[];
    }[];
  }[];
  imageLayers: Layer[];
  languageLayers?: TextLayer[];
};
function template(format: 'comic' | 'manhwa'): Document {
  const make = (): Container => {
    const id = crypto.randomUUID(),
      width = format === 'comic' ? 210 : 800,
      height = format === 'comic' ? 297 : 1600,
      safe = format === 'comic' ? 10 : 30;
    return {
      id,
      width,
      height,
      safe,
      panels: [
        {
          id: crypto.randomUUID(),
          x: safe,
          y: safe,
          width: width - 2 * safe,
          height: height / 2 - 2 * safe,
          order: 0,
          notes: '',
        },
        {
          id: crypto.randomUUID(),
          x: safe,
          y: height / 2,
          width: width - 2 * safe,
          height: height / 2 - safe,
          order: 1,
          notes: '',
        },
      ],
      ...(format === 'manhwa' ? { gapAfter: 80 } : {}),
    };
  };
  return {
    schemaVersion: 1,
    title: format === 'comic' ? 'Comic' : 'Manhwa',
    format,
    direction: format === 'comic' ? 'ltr' : 'vertical',
    series: { id: crypto.randomUUID(), title: 'Series' },
    issues: [
      {
        id: crypto.randomUUID(),
        title: 'Issue 1',
        chapters: [
          {
            id: crypto.randomUUID(),
            title: 'Chapter 1',
            pages: format === 'comic' ? [make()] : [],
            chunks: format === 'manhwa' ? [make(), make()] : [],
            spreads: [],
          },
        ],
      },
    ],
    imageLayers: [],
  };
}
function AssetImage({ uploadId }: { uploadId: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let active = true,
      url = '';
    void fetch('/v1/assets/' + uploadId + '/download')
      .then((r) => {
        if (!r.ok) throw new Error('asset unavailable');
        return r.blob();
      })
      .then((b) => {
        url = URL.createObjectURL(b);
        if (active) setUrl(url);
        else URL.revokeObjectURL(url);
      })
      .catch(() => {});
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [uploadId]);
  return url ? (
    <img
      src={url}
      alt="Изображение панели"
      style={{ width: '100%', height: '100%', objectFit: 'contain' }}
    />
  ) : null;
}
export function ComicPages({ projectId, csrf }: { projectId: string; csrf: string }) {
  const base = `/v1/projects/${projectId}/visual/comics`,
    [items, setItems] = useState<{ id: string; title: string; version: number }[]>([]),
    [row, setRow] = useState<{
      id: string;
      comic_id: string;
      version: number;
      document: Document;
      imageLayers: (Layer & { approved: boolean })[];
      canEdit: boolean;
      issues: { code: string }[];
    } | null>(null),
    [exportJob, setExportJob] = useState(''),
    [sceneRefs, setSceneRefs] = useState('[]'),
    [proposalJob, setProposalJob] = useState(''),
    [replaceLayer, setReplaceLayer] = useState(''),
    [language, setLanguage] = useState(''),
    [selected, setSelected] = useState(''),
    [message, setMessage] = useState(''),
    [source, setSource] = useState(''),
    [bible, setBible] = useState(''),
    [resources, setResources] = useState<{ versionId: string; uploadId: string }[]>([]);
  const [x, setX] = useState(10),
    [y, setY] = useState(10),
    [width, setWidth] = useState(100),
    [height, setHeight] = useState(100),
    [merge, setMerge] = useState(''),
    [rows, setRows] = useState(2),
    [columns, setColumns] = useState(1);
  async function refresh() {
    setItems((await textRequest(base, csrf)).items);
    setResources((await textRequest('/v1/resources?projectId=' + projectId, csrf)).items);
  }
  useEffect(() => {
    void refresh().catch((e) => setMessage(String(e)));
  }, [projectId, csrf]);
  async function run(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      setMessage(String(e));
    }
  }
  async function open(id: string) {
    setRow(await textRequest(base + '/' + id, csrf));
    setSelected('');
  }
  const containers =
      row?.document.issues.flatMap((i) =>
        i.chapters.flatMap((ch) => (row.document.format === 'comic' ? ch.pages : ch.chunks)),
      ) ?? [],
    container = containers.find((c) => c.panels.some((p) => p.id === selected)),
    panel = container?.panels.find((p) => p.id === selected);
  async function command(command: unknown) {
    if (!row) return;
    const result = await textRequest(base + '/' + row.id + '/commands', csrf, {
      expectedVersion: row.version,
      command,
    });
    const next = await textRequest(base + '/' + result.id, csrf);
    setRow(next);
    await refresh();
    setMessage(`Компоновка сохранена v${next.version}`);
  }
  function select(p: Panel) {
    setSelected(p.id);
    setX(p.x);
    setY(p.y);
    setWidth(p.width);
    setHeight(p.height);
  }
  const input = (label: string, value: number, fn: (n: number) => void) => (
    <label>
      {label}
      <input type="number" value={value} onChange={(e) => fn(+e.target.value)} />
    </label>
  );
  return (
    <section aria-label="Страницы комикса">
      <h2>Комикс и вертикальная манхва</h2>
      <label>
        Точные scene refs JSON
        <textarea value={sceneRefs} onChange={(e) => setSceneRefs(e.target.value)} />
      </label>
      {(['comic', 'manhwa'] as const).map((format) => (
        <button
          key={'plan' + format}
          onClick={() =>
            void run(async () => {
              const r = await textRequest(base + '/plan', csrf, {
                sources: JSON.parse(sceneRefs),
                format,
              });
              await refresh();
              await open(r.id);
              setMessage('Fake panel plan; image jobs создаются отдельно в Вариантах изображения');
            })
          }
        >
          Fake panel plan {format}
        </button>
      ))}
      {(['comic', 'manhwa'] as const).map((format) => (
        <button
          key={format}
          onClick={() =>
            void run(async () => {
              const r = await textRequest(base, csrf, {
                document: template(format),
                expectedVersion: 0,
              });
              await refresh();
              await open(r.id);
            })
          }
        >
          Создать {format}
        </button>
      ))}
      <select
        aria-label="Версия компоновки"
        value={row?.id ?? ''}
        onChange={(e) => void run(() => open(e.target.value))}
      >
        <option value="">Открыть компоновку</option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.title} v{i.version}
          </option>
        ))}
      </select>
      {row && (
        <>
          <p>
            {row.document.format === 'manhwa'
              ? 'Вертикальная лента из chunks'
              : 'Страницы; размеры в мм'}
            ; {row.document.direction}
          </p>
          <label>
            Показать язык
            <select value={language} onChange={(e) => setLanguage(e.target.value)}>
              <option value="">Без текста</option>
              {row.document.languageLayers?.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.language} {l.direction}
                </option>
              ))}
            </select>
          </label>
          <div aria-label="Порядок чтения">
            {containers.map((c) => (
              <article
                key={c.id}
                aria-label={row.document.format === 'manhwa' ? 'Chunk ' + c.id : 'Page ' + c.id}
                style={{
                  position: 'relative',
                  width: 'min(100%, 420px)',
                  aspectRatio: `${c.width}/${c.height}`,
                  border: '1px solid #777',
                  marginBottom: c.gapAfter ?? 20,
                  background: 'white',
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    inset: `${(c.safe / c.height) * 100}% ${(c.safe / c.width) * 100}%`,
                    border: '1px dashed #aaa',
                  }}
                />
                {[...c.panels]
                  .sort((a, b) => a.order - b.order)
                  .map((p) => (
                    <button
                      key={p.id}
                      aria-label={`Панель ${p.id}`}
                      onClick={() => select(p)}
                      style={{
                        position: 'absolute',
                        left: (p.x / c.width) * 100 + '%',
                        top: (p.y / c.height) * 100 + '%',
                        width: (p.width / c.width) * 100 + '%',
                        height: (p.height / c.height) * 100 + '%',
                        border: p.id === selected ? '3px solid #0f62fe' : '1px solid #333',
                        background: 'transparent',
                      }}
                    >
                      <span>{p.order + 1}</span>
                      {row.document.imageLayers
                        .filter((l) => l.panelId === p.id)
                        .map((l) => {
                          const asset = resources.find((r) => r.versionId === l.assetVersionId);
                          return asset ? <AssetImage key={l.id} uploadId={asset.uploadId} /> : null;
                        })}
                      {row.document.languageLayers
                        ?.filter((l) => l.id === language)
                        .flatMap((l) =>
                          l.objects
                            .filter((o) => o.panelId === p.id)
                            .sort((a, b) => a.order - b.order)
                            .map((o) => (
                              <span
                                key={o.id}
                                dir={l.direction}
                                style={{
                                  position: 'absolute',
                                  left: (o.x / p.width) * 100 + '%',
                                  top: (o.y / p.height) * 100 + '%',
                                  width: (o.width / p.width) * 100 + '%',
                                  height: (o.height / p.height) * 100 + '%',
                                  fontSize: (420 / c.width) * o.fontSize,
                                  background: o.kind === 'sfx' ? 'transparent' : 'white',
                                  color: 'black',
                                  border: '1px solid black',
                                  borderRadius: o.kind === 'caption' ? 0 : '40%',
                                  overflow: 'hidden',
                                  whiteSpace: 'pre-wrap',
                                }}
                              >
                                {o.text}
                              </span>
                            )),
                        )}
                    </button>
                  ))}
              </article>
            ))}
          </div>
          {panel && container && (
            <fieldset disabled={!row.canEdit}>
              <legend>Панель {panel.id}</legend>
              {input('Panel X', x, setX)}
              {input('Panel Y', y, setY)}
              {input('Panel width', width, setWidth)}
              {input('Panel height', height, setHeight)}
              <button
                onClick={() =>
                  void run(() =>
                    command({ type: 'resize', panelId: panel.id, x, y, width, height }),
                  )
                }
              >
                Resize панели
              </button>
              <button
                onClick={() =>
                  void run(() =>
                    command({
                      type: 'reorder',
                      containerId: container.id,
                      panelIds: [...container.panels]
                        .sort((a, b) => b.order - a.order)
                        .map((p) => p.id),
                    }),
                  )
                }
              >
                Обратить порядок панелей
              </button>
              {(['x', 'y'] as const).map((axis) => (
                <button
                  key={axis}
                  onClick={() =>
                    void run(() =>
                      command({
                        type: 'split',
                        panelId: panel.id,
                        axis,
                        ratio: 0.5,
                        newPanelId: crypto.randomUUID(),
                      }),
                    )
                  }
                >
                  Split {axis}
                </button>
              ))}
              <select
                aria-label="Панель для merge"
                value={merge}
                onChange={(e) => setMerge(e.target.value)}
              >
                <option value="">Вторая панель</option>
                {container.panels
                  .filter((p) => p.id !== panel.id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.id}
                    </option>
                  ))}
              </select>
              <button
                onClick={() =>
                  void run(() => command({ type: 'merge', targetId: panel.id, sourceId: merge }))
                }
              >
                Merge панелей
              </button>
              {input('Grid rows', rows, setRows)}
              {input('Grid columns', columns, setColumns)}
              <button
                onClick={() =>
                  void run(() =>
                    command({
                      type: 'grid',
                      containerId: container.id,
                      rows,
                      columns,
                      gap: row.document.format === 'comic' ? 5 : 30,
                      newPanelIds: [],
                    }),
                  )
                }
              >
                Применить grid
              </button>
              <label>
                Reviewed proposal job
                <input value={proposalJob} onChange={(e) => setProposalJob(e.target.value)} />
              </label>
              <label>
                Заменить image layer ID (пусто: новый)
                <input value={replaceLayer} onChange={(e) => setReplaceLayer(e.target.value)} />
              </label>
              <button
                onClick={() =>
                  void run(async () => {
                    const r = await textRequest(base + '/' + row.id + '/attach-proposal', csrf, {
                      panelId: panel.id,
                      jobId: proposalJob,
                      ...(replaceLayer ? { layerId: replaceLayer } : {}),
                      expectedVersion: row.version,
                    });
                    await open(r.id);
                    await refresh();
                  })
                }
              >
                Прикрепить проверенный image proposal
              </button>
              <label>
                Image asset version
                <input value={source} onChange={(e) => setSource(e.target.value)} />
              </label>
              <label>
                Image bible version
                <input value={bible} onChange={(e) => setBible(e.target.value)} />
              </label>
              <button
                onClick={() =>
                  void run(async () => {
                    const document = structuredClone(row.document);
                    document.imageLayers.push({
                      id: crypto.randomUUID(),
                      panelId: panel.id,
                      assetVersionId: source,
                      bibleVersionId: bible,
                      opacity: 1,
                    });
                    const r = await textRequest(base, csrf, {
                      document,
                      comicId: row.comic_id,
                      expectedVersion: row.version,
                    });
                    await open(r.id);
                    await refresh();
                  })
                }
              >
                Добавить image layer
              </button>
            </fieldset>
          )}
          <div aria-label="Экспорт комикса">
            {['pdf', 'png', 'web', 'editable'].map((format) => (
              <button
                key={format}
                onClick={() =>
                  void run(async () => {
                    const r = await textRequest(base + '/' + row.id + '/exports', csrf, {
                      format,
                      languageLayerId: language || null,
                    });
                    setExportJob(r.id);
                    setMessage('Export queued ' + r.id);
                  })
                }
              >
                Экспорт comic {format}
              </button>
            ))}
            <label>
              Comic export job
              <input value={exportJob} onChange={(e) => setExportJob(e.target.value)} />
            </label>
            <button
              onClick={() =>
                void run(async () => {
                  const r = await textRequest('/v1/studios/exports/' + exportJob, csrf);
                  if (!r.bytes) {
                    setMessage(r.state);
                    return;
                  }
                  const bytes = Uint8Array.from(atob(r.bytes), (c) => c.charCodeAt(0)),
                    url = URL.createObjectURL(new Blob([bytes]));
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'comic.' + (r.format === 'pdf' ? 'pdf' : r.format + '.zip');
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                })
              }
            >
              Скачать comic artifact
            </button>
          </div>
          <LetteringEditor
            key={row.id}
            layers={row.document.languageLayers ?? []}
            panels={containers.flatMap((c) => c.panels)}
            disabled={!row.canEdit}
            save={async (layers) => {
              const r = await textRequest(base, csrf, {
                document: { ...row.document, languageLayers: layers },
                comicId: row.comic_id,
                expectedVersion: row.version,
              });
              await open(r.id);
              await refresh();
            }}
          />
          <ul aria-label="Lettering issues">
            {row.issues.map((i, n) => (
              <li key={n}>{i.code}</li>
            ))}
          </ul>
          {row.imageLayers.map((l) => (
            <p key={l.id}>
              {l.assetVersionId}: {l.approved ? 'approved' : 'proposed'}{' '}
              <button
                onClick={() =>
                  void run(async () => {
                    await textRequest(base + '/' + row.id + '/approve-image', csrf, {
                      layerId: l.id,
                    });
                    setRow(await textRequest(base + '/' + row.id, csrf));
                  })
                }
              >
                Утвердить изображение панели
              </button>
            </p>
          ))}
        </>
      )}
      <p role="status">{message}</p>
    </section>
  );
}
