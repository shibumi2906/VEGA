import { NativeRefinementPanel } from '../projects/NativeRefinementPanel';
import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
import { useEffect, useState } from 'react';
import { textRequest, textBase } from '../collaboration/TextWorkspace';
type Node = {
  id: string;
  parentId: string | null;
  kind: string;
  position: number;
  data: Record<string, unknown>;
  text?: string;
};
type Book = {
  id: string;
  nodes: Node[];
  canEdit: boolean;
  chapters: { id: string; hash: string }[];
  approvals: { chapter_id: string }[];
};
function inReadingOrder(nodes: Node[]) {
  const children = new Map<string | null, Node[]>();
  for (const n of nodes) children.set(n.parentId, [...(children.get(n.parentId) ?? []), n]);
  const next = (id: string | null) =>
      [...(children.get(id) ?? [])].sort((a, b) => b.position - a.position),
    pending = next(null),
    result: Node[] = [];
  while (pending.length) {
    const n = pending.pop()!;
    result.push(n);
    pending.push(...next(n.id));
  }
  return result;
}
const heading = (n: Node) => ['series', 'volume', 'part', 'chapter'].includes(String(n.data.type));
export function BookEditor({ projectId, csrf }: { projectId: string; csrf: string }) {
  const [dirty, setDirty] = useState(false);
  const [exportId, setExportId] = useState('');
  const [download, setDownload] = useState<{ url: string; name: string } | null>(null);
  const [resources, setResources] = useState<
    { versionId: string; name: string; state: string; mime: string }[]
  >([]);
  const [items, setItems] = useState<{ workId: string; branchId: string; title: string }[]>([]),
    [selected, setSelected] = useState(''),
    [book, setBook] = useState<Book | null>(null),
    [title, setTitle] = useState('Новая книга'),
    [message, setMessage] = useState('');
  const scope = items.find((i) => i.branchId === selected),
    base = scope ? textBase({ projectId, ...scope }) + '/book' : '';
  async function refresh() {
    setItems((await textRequest(`/v1/projects/${projectId}/text-documents`, csrf)).items);
  }
  useEffect(() => {
    void refresh().catch((e) => setMessage(operatorError(e)));
    void textRequest('/v1/resources?projectId=' + projectId, csrf)
      .then((result) => setResources(result.items))
      .catch((e) => setMessage(operatorError(e)));
  }, [projectId, csrf]);
  async function run(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      setMessage(operatorError(e));
    }
  }
  function edit(id: string, patch: Partial<Node>) {
    if (book) {
      setDirty(true);
      setBook({ ...book, nodes: book.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) });
    }
  }
  function add(type: string, parentId: string) {
    if (!book) return;
    const node: Node = {
      id: crypto.randomUUID(),
      parentId,
      kind: type === 'chapter' ? 'scene' : type === 'comment' ? 'comment' : 'beat',
      position:
        Math.max(-1, ...book.nodes.filter((n) => n.parentId === parentId).map((n) => n.position)) +
        1,
      data: {
        type,
        ...(type === 'chapter' ? { title: 'Новая глава' } : {}),
        ...(type === 'illustration' ? { alt: '', assetVersionId: '' } : {}),
        ...(type === 'table'
          ? {
              rows: [
                ['Column 1', 'Column 2'],
                ['', ''],
              ],
            }
          : {}),
      },
      text: type === 'chapter' ? 'Новая глава' : '',
    };
    let nodes = book.nodes;
    if (type === 'footnote' || type === 'comment') {
      const descendants = new Set([parentId]);
      for (const n of inReadingOrder(book.nodes))
        if (n.parentId && descendants.has(n.parentId)) descendants.add(n.id);
      const paragraph = inReadingOrder(book.nodes)
        .filter((n) => descendants.has(n.id) && n.data.type === 'paragraph')
        .at(-1);
      if (!paragraph) {
        setMessage(ui('ui.0bc37eb2e89a'));
        return;
      }
      const key = type === 'footnote' ? 'noteIds' : 'commentIds';
      nodes = nodes.map((n) =>
        n.id === paragraph.id
          ? { ...n, data: { ...n.data, [key]: [...((n.data[key] as string[]) ?? []), node.id] } }
          : n,
      );
    }
    setDirty(true);
    setBook({ ...book, nodes: [...nodes, node] });
  }
  const ordered = book ? inReadingOrder(book.nodes) : [],
    root = ordered.find((n) => n.kind === 'root'),
    style = root?.data.style as Record<string, string | number> | undefined;
  return (
    <section aria-label={ui('ui.1f937cb966b7')}>
      <h2>{ui('ui.be11c91c5c1b')}</h2>
      <label>
        {ui('ui.244a4f31fc86')}
        <input value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <button
        onClick={() =>
          void run(async () => {
            await textRequest(`/v1/projects/${projectId}/books`, csrf, {
              title,
              style: {
                language: 'ru',
                style: 'Literary',
                pov: 'third_limited',
                tense: 'past',
                font: 'DroidSansMono',
                fontSize: 12,
              },
            });
            await refresh();
            setMessage(ui('ui.191cc1a0705a'));
          })
        }
      >
        {ui('ui.2d1786b51bb8')}
      </button>
      <select
        aria-label={ui('ui.595d867e037d')}
        value={selected}
        onChange={(e) =>
          void run(async () => {
            setSelected(e.target.value);
            setBook(null);
            const item = items.find((i) => i.branchId === e.target.value)!;
            setBook(await textRequest(textBase({ projectId, ...item }) + '/book', csrf));
            setDirty(false);
            setExportId('');
          })
        }
      >
        <option value="">{ui('ui.41cca03f8ad0')}</option>
        {items.map((i) => (
          <option key={i.branchId} value={i.branchId}>
            {i.title}
          </option>
        ))}
      </select>
      {book && (
        <>
          {style && root && (
            <fieldset disabled={!book.canEdit}>
              <legend>{ui('ui.c6fa59790640')}</legend>
              <label>
                {ui('ui.8303331d499a')}
                <input
                  value={style.language}
                  onChange={(e) =>
                    edit(root.id, {
                      data: { ...root.data, style: { ...style, language: e.target.value } },
                    })
                  }
                />
              </label>
              <label>
                {ui('ui.fe2e7be178a9')}
                <textarea
                  aria-label={ui('ui.fe2e7be178a9')}
                  value={style.style}
                  onChange={(e) =>
                    edit(root.id, {
                      data: { ...root.data, style: { ...style, style: e.target.value } },
                    })
                  }
                />
              </label>
              <label>
                {ui('ui.b997210679d9')}
                <select
                  aria-label={ui('ui.b997210679d9')}
                  value={style.pov}
                  onChange={(e) =>
                    edit(root.id, {
                      data: { ...root.data, style: { ...style, pov: e.target.value } },
                    })
                  }
                >
                  {['first', 'third_limited', 'omniscient'].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label>
                {ui('ui.94f2ae78ed62')}
                <select
                  aria-label={ui('ui.94f2ae78ed62')}
                  value={style.tense}
                  onChange={(e) =>
                    edit(root.id, {
                      data: { ...root.data, style: { ...style, tense: e.target.value } },
                    })
                  }
                >
                  {['past', 'present'].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label>
                {ui('ui.38ff4f7966de')}
                <select
                  aria-label={ui('ui.38ff4f7966de')}
                  value={style.font}
                  onChange={(e) =>
                    edit(root.id, {
                      data: { ...root.data, style: { ...style, font: e.target.value } },
                    })
                  }
                >
                  {['DroidSansMono', 'NotoNaskhArabic'].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label>
                {ui('ui.414043dcac56')}
                <input
                  type="number"
                  min="8"
                  max="32"
                  value={style.fontSize}
                  onChange={(e) =>
                    edit(root.id, {
                      data: { ...root.data, style: { ...style, fontSize: +e.target.value } },
                    })
                  }
                />
              </label>
            </fieldset>
          )}
          {dirty && <p>{ui('ui.96d5ad0da3b9')}</p>}
          <aside aria-label={ui('ui.d16f5e343ecb')}>
            {ordered
              .filter((n) => n.data.type === 'outline')
              .map((n) => (
                <label key={n.id}>
                  {ui('ui.610d4c2115f6')}
                  <textarea
                    aria-label={`План книги ${n.id}`}
                    disabled={!book.canEdit}
                    value={n.text ?? ''}
                    onChange={(e) => edit(n.id, { text: e.target.value })}
                  />
                </label>
              ))}
          </aside>
          <fieldset disabled={!book.canEdit}>
            <legend>{ui('ui.f1bf33b30306')}</legend>
            {ordered
              .filter((n) => !['root'].includes(n.kind) && n.data.type !== 'outline')
              .map((n) => (
                <div key={n.id}>
                  <label>
                    {String(n.data.type)}
                    <textarea
                      aria-label={`${n.data.type} ${n.id}`}
                      value={heading(n) ? String(n.data.title ?? n.text ?? '') : (n.text ?? '')}
                      onChange={(e) =>
                        edit(
                          n.id,
                          heading(n)
                            ? { data: { ...n.data, title: e.target.value } }
                            : { text: e.target.value },
                        )
                      }
                    />
                  </label>
                  {n.data.type === 'table' && (
                    <label>
                      {ui('ui.3e1ef9272f24')}
                      <textarea
                        value={(n.data.rows as string[][]).map((r) => r.join('\t')).join('\n')}
                        onChange={(e) =>
                          edit(n.id, {
                            data: {
                              ...n.data,
                              rows: e.target.value.split('\n').map((r) => r.split('\t')),
                            },
                          })
                        }
                      />
                    </label>
                  )}
                  {n.data.type === 'illustration' && (
                    <>
                      <label>
                        Версия иллюстрации
                        <select
                          value={String(n.data.assetVersionId ?? '')}
                          onChange={(e) =>
                            edit(n.id, { data: { ...n.data, assetVersionId: e.target.value } })
                          }
                        >
                          <option value="">Выберите файл</option>
                          {typeof n.data.assetVersionId === 'string' &&
                            n.data.assetVersionId &&
                            !resources.some(
                              (r) =>
                                r.versionId === n.data.assetVersionId &&
                                r.state === 'clean' &&
                                r.mime === 'image/png',
                            ) && (
                              <option value={String(n.data.assetVersionId)}>
                                Текущая версия · {String(n.data.assetVersionId)}
                              </option>
                            )}
                          {resources
                            .filter((r) => r.state === 'clean' && r.mime === 'image/png')
                            .map((r) => (
                              <option key={r.versionId} value={r.versionId}>
                                {r.name} · {r.versionId}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label>
                        Описание иллюстрации
                        <input
                          value={String(n.data.alt ?? '')}
                          onChange={(e) => edit(n.id, { data: { ...n.data, alt: e.target.value } })}
                        />
                      </label>
                    </>
                  )}
                  {n.data.type === 'chapter' && (
                    <>
                      <button onClick={() => add('paragraph', n.id)}>
                        {ui('ui.b26b2140c260')}
                      </button>
                      <button onClick={() => add('table', n.id)}>{ui('ui.85ee533ac187')}</button>
                      <button onClick={() => add('footnote', n.id)}>{ui('ui.9a3f795589f5')}</button>
                      <button onClick={() => add('comment', n.id)}>{ui('ui.d8ab525c4bcc')}</button>
                      <button onClick={() => add('illustration', n.id)}>
                        Добавить иллюстрацию
                      </button>
                    </>
                  )}
                </div>
              ))}
            <button
              onClick={() => add('chapter', book.nodes.find((n) => n.data.type === 'part')!.id)}
            >
              {ui('ui.81eff2d92091')}
            </button>
            <button
              onClick={() =>
                void run(async () => {
                  await textRequest(base, csrf, { expectedHead: book.id, nodes: book.nodes });
                  setBook(await textRequest(base, csrf));
                  setDirty(false);
                  setMessage(ui('ui.6ce6508989f4'));
                })
              }
            >
              {ui('ui.b372861a5997')}
            </button>
          </fieldset>
          {book.chapters.map((ch) => (
            <button
              key={ch.id}
              disabled={dirty}
              onClick={() =>
                void run(async () => {
                  await textRequest(base + '/approve-chapter', csrf, {
                    revisionId: book.id,
                    chapterId: ch.id,
                    hash: ch.hash,
                    reason: 'Human chapter review',
                  });
                  setBook(await textRequest(base, csrf));
                })
              }
            >
              {book.approvals.some((a) => a.chapter_id === ch.id)
                ? 'Глава утверждена'
                : 'Утвердить главу'}{' '}
              {ch.id}
            </button>
          ))}
          {['epub', 'docx', 'pdf'].map((format) => (
            <button
              key={format}
              disabled={dirty}
              onClick={() =>
                void run(async () => {
                  const r = await textRequest(base + '/exports', csrf, {
                    revisionId: book.id,
                    format,
                  });
                  setExportId(r.id);
                  setMessage(`Экспорт ${format}: ${r.id}`);
                })
              }
            >
              {ui('ui.354cb288fde5')}
              {format}
            </button>
          ))}
          {exportId && (
            <button
              onClick={() =>
                void run(async () => {
                  const r = await textRequest('/v1/books/exports/' + exportId, csrf);
                  if (!r.bytes) {
                    setMessage(`Экспорт: ${r.state}`);
                    return;
                  }
                  if (download) URL.revokeObjectURL(download.url);
                  const bytes = Uint8Array.from(atob(r.bytes), (c) => c.charCodeAt(0));
                  setDownload({
                    url: URL.createObjectURL(new Blob([bytes])),
                    name: `book.${r.format}`,
                  });
                })
              }
            >
              {ui('ui.d393c5246995')}
            </button>
          )}
          {download && (
            <a href={download.url} download={download.name}>
              {ui('ui.eec20fb985a0')}
            </a>
          )}
        </>
      )}
      <p role="status">{message}</p>
      {scope && book && (
        <NativeRefinementPanel
          key={scope.branchId}
          projectId={projectId}
          csrf={csrf}
          sourceRef={{ kind: 'book', id: book.id, workId: scope.workId, branchId: scope.branchId }}
          dirty={dirty}
          currentDocument={book.nodes}
          onSaved={async () => {
            setBook(await textRequest(base, csrf));
            setDirty(false);
            await refresh();
          }}
        />
      )}
    </section>
  );
}
