import { NativeRefinementPanel } from '../../projects/NativeRefinementPanel';
import { operatorError, stateLabel } from '@vega/i18n';
import { ui } from '@vega/i18n';
import { LetteringEditor, type TextLayer } from '../lettering/LetteringEditor';
import { useEffect, useState } from 'react';
import { textRequest } from '../../collaboration/TextWorkspace';
import { paperSizesMm } from '@vega/domain/releases/profiles';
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
function template(format: 'comic' | 'manhwa', paper: keyof typeof paperSizesMm): Document {
  const make = (): Container => {
    const id = crypto.randomUUID(),
      width = format === 'comic' ? paperSizesMm[paper].width : 800,
      height = format === 'comic' ? paperSizesMm[paper].height : 1600,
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
      alt={ui('ui.788084bab4fd')}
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
    [resources, setResources] = useState<
      { versionId: string; uploadId: string; name: string; state: string; mime: string }[]
    >([]),
    [approvedStyles, setApprovedStyles] = useState<
      { id: string; title: string; version: number }[]
    >([]),
    [libraryVersion, setLibraryVersion] = useState(''),
    [styleVersion, setStyleVersion] = useState('');
  const [x, setX] = useState(10),
    [y, setY] = useState(10),
    [width, setWidth] = useState(100),
    [height, setHeight] = useState(100),
    [merge, setMerge] = useState(''),
    [rows, setRows] = useState(2),
    [columns, setColumns] = useState(1);
  const [paper, setPaper] = useState<keyof typeof paperSizesMm>('A4');
  async function refresh() {
    const [comics, library, styles] = await Promise.all([
      textRequest(base, csrf),
      textRequest('/v1/resources?projectId=' + projectId, csrf),
      textRequest('/v1/projects/' + projectId + '/visual/bibles', csrf),
    ]);
    setItems(comics.items);
    setResources(library.items);
    setApprovedStyles(styles.items.filter((style: { approved: boolean }) => style.approved));
  }
  useEffect(() => {
    void refresh().catch((e) => setMessage(operatorError(e)));
  }, [projectId, csrf]);
  async function run(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      setMessage(operatorError(e));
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
    <section aria-label={ui('ui.d7add2775208')}>
      <h2>{ui('ui.3ad818676410')}</h2>
      <label>
        Формат страниц комикса
        <select
          value={paper}
          onChange={(e) => setPaper(e.target.value as keyof typeof paperSizesMm)}
        >
          <option value="A4">A4</option>
          <option value="A5">A5</option>
        </select>
      </label>
      {row?.document.format === 'comic' && (
        <button
          disabled={!row.canEdit}
          onClick={() =>
            void run(async () => {
              const size = paperSizesMm[paper];
              const document = structuredClone(row.document);
              const pages = document.issues.flatMap((issue) =>
                issue.chapters.flatMap((chapter) => chapter.pages),
              );
              if (
                pages.some((page) =>
                  page.panels.some(
                    (p) =>
                      p.x + p.width > size.width - page.safe ||
                      p.y + p.height > size.height - page.safe,
                  ),
                )
              ) {
                setMessage(
                  'Панели выходят за безопасную область нового формата. Измените их размеры и расположение.',
                );
                return;
              }
              for (const page of pages) {
                page.width = size.width;
                page.height = size.height;
              }
              const saved = await textRequest(base, csrf, {
                comicId: row.comic_id,
                expectedVersion: row.version,
                document,
              });
              await refresh();
              await open(saved.id);
              setMessage('Формат страниц сохранён в новой версии.');
            })
          }
        >
          Применить формат к текущей версии комикса
        </button>
      )}
      <label>
        {ui('ui.cbd877f08fd3')}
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
              setMessage(ui('ui.99623bb60db5'));
            })
          }
        >
          {ui('ui.12f9179ab836')}
          {format}
        </button>
      ))}
      {(['comic', 'manhwa'] as const).map((format) => (
        <button
          key={format}
          onClick={() =>
            void run(async () => {
              const r = await textRequest(base, csrf, {
                document: template(format, paper),
                expectedVersion: 0,
              });
              await refresh();
              await open(r.id);
            })
          }
        >
          {ui('ui.ff6518457c1e')}
          {format}
        </button>
      ))}
      <select
        aria-label={ui('ui.4c9da4faa5d3')}
        value={row?.id ?? ''}
        onChange={(e) => void run(() => open(e.target.value))}
      >
        <option value="">{ui('ui.f47104bb239b')}</option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.title}
            {ui('ui.e40f814f7ee9')}
            {i.version}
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
            {ui('ui.a11baab88739')}
            <select value={language} onChange={(e) => setLanguage(e.target.value)}>
              <option value="">{ui('ui.21bf01c0626a')}</option>
              {row.document.languageLayers?.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.language} {l.direction}
                </option>
              ))}
            </select>
          </label>
          <div aria-label={ui('ui.1f6e00077acd')}>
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
              <legend>
                {ui('ui.b7894fc8b9f2')}
                {panel.id}
              </legend>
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
                {ui('ui.ee6410d6b169')}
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
                {ui('ui.f3b70008da11')}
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
                  {ui('ui.d5ee5f600d23')}
                  {axis}
                </button>
              ))}
              <select
                aria-label={ui('ui.d6bd2f487637')}
                value={merge}
                onChange={(e) => setMerge(e.target.value)}
              >
                <option value="">{ui('ui.8760590e2570')}</option>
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
                {ui('ui.5b50d20fc3a6')}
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
                {ui('ui.287658aaf7d4')}
              </button>
              <label>
                Изображение из библиотеки
                <select value={libraryVersion} onChange={(e) => setLibraryVersion(e.target.value)}>
                  <option value="">Выберите версию</option>
                  {resources
                    .filter((r) => r.mime === 'image/png' && r.state === 'clean')
                    .map((r) => (
                      <option key={r.versionId} value={r.versionId}>
                        {r.name} · {r.versionId}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Утверждённый визуальный стиль
                <select value={styleVersion} onChange={(e) => setStyleVersion(e.target.value)}>
                  <option value="">Выберите версию</option>
                  {approvedStyles.map((style) => (
                    <option key={style.id} value={style.id}>
                      {style.title} · v{style.version}
                    </option>
                  ))}
                </select>
              </label>
              <button
                disabled={!libraryVersion || !styleVersion}
                onClick={() =>
                  void run(async () => {
                    const document = {
                      ...row.document,
                      imageLayers: [
                        ...row.document.imageLayers,
                        {
                          id: crypto.randomUUID(),
                          panelId: panel.id,
                          assetVersionId: libraryVersion,
                          bibleVersionId: styleVersion,
                          opacity: 1,
                        },
                      ],
                    };
                    const result = await textRequest(base, csrf, {
                      document,
                      comicId: row.comic_id,
                      expectedVersion: row.version,
                    });
                    await open(result.id);
                    await refresh();
                  })
                }
              >
                Добавить изображение в панель
              </button>
              <label>
                {ui('ui.813b40d7c56c')}
                <input value={proposalJob} onChange={(e) => setProposalJob(e.target.value)} />
              </label>
              <label>
                {ui('ui.d2d57a00ee3e')}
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
                {ui('ui.ec8e63eb07a5')}
              </button>
              <label>
                {ui('ui.9f24e3f68dc6')}
                <input value={source} onChange={(e) => setSource(e.target.value)} />
              </label>
              <label>
                {ui('ui.3b8e2901dbde')}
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
                {ui('ui.e21be3528f02')}
              </button>
            </fieldset>
          )}
          <div aria-label={ui('ui.2170f9a9d26b')}>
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
                    setMessage(ui('ui.71ec34d006f2') + r.id);
                  })
                }
              >
                {ui('ui.e2a93b0e36d9')}
                {format}
              </button>
            ))}
            <label>
              {ui('ui.bb42f4ab7bc8')}
              <input value={exportJob} onChange={(e) => setExportJob(e.target.value)} />
            </label>
            <button
              onClick={() =>
                void run(async () => {
                  const r = await textRequest('/v1/studios/exports/' + exportJob, csrf);
                  if (!r.bytes) {
                    setMessage(stateLabel(r.state));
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
              {ui('ui.8d76994cb6d7')}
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
          <ul aria-label={ui('ui.d8e601e6ccc3')}>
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
                {ui('ui.cb4817af4dad')}
              </button>
            </p>
          ))}
        </>
      )}
      <p role="status">{message}</p>
      {row && (
        <NativeRefinementPanel
          key={row.comic_id}
          projectId={projectId}
          csrf={csrf}
          sourceRef={{ kind: 'comic', id: row.id }}
          currentDocument={row.document}
          onSaved={async (ref) => {
            await open(ref.id);
            await refresh();
          }}
        />
      )}
    </section>
  );
}
