import { useEffect, useState } from 'react';
import type { ColoringDocument, VectorObject } from '@vega/domain';
import { textRequest } from '../collaboration/TextWorkspace';
export function ColoringEditor({ projectId, csrf }: { projectId: string; csrf: string }) {
  const base = `/v1/projects/${projectId}/coloring`,
    [items, setItems] = useState<{ id: string; version: number; title: string }[]>([]),
    [row, setRow] = useState<{
      id: string;
      document_id: string;
      version: number;
      canEdit: boolean;
    } | null>(null),
    [draft, setDraft] = useState<ColoringDocument | null>(null),
    [message, setMessage] = useState(''),
    [exportJob, setExportJob] = useState(''),
    [geometryReview, setGeometryReview] = useState(''),
    [openedProposal, setOpenedProposal] = useState(''),
    [quote, setQuote] = useState(''),
    [source, setSource] = useState(''),
    [bible, setBible] = useState(''),
    [job, setJob] = useState(''),
    [issues, setIssues] = useState<{ code: string; objectId: string | null }[]>([]);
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
  async function open(id: string) {
    const r = await textRequest(base + '/' + id, csrf);
    setRow(r);
    setDraft(r.document);
    setIssues(r.issues ?? []);
  }
  function change(fn: (d: ColoringDocument) => void) {
    if (!draft) return;
    const d = structuredClone(draft);
    fn(d);
    setDraft(d);
  }
  function download(svg: string) {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'coloring.svg';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="vega-studio" aria-label="Редактор раскраски">
      <h2>Раскраска</h2>
      <button
        onClick={() =>
          void run(async () => {
            const r = await textRequest(base + '/create', csrf, {});
            await refresh();
            await open(r.id);
          })
        }
      >
        Создать раскраску
      </button>
      <select
        aria-label="Версия раскраски"
        value={row?.id ?? ''}
        onChange={(e) => void run(() => open(e.target.value))}
      >
        <option value="">Открыть</option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.title} v{i.version}
          </option>
        ))}
      </select>
      {draft && row && (
        <>
          <fieldset disabled={!row.canEdit}>
            <legend>Ручной векторный документ</legend>
            <label>
              Название раскраски
              <input
                value={draft.title}
                onChange={(e) =>
                  change((d) => {
                    d.title = e.target.value;
                  })
                }
              />
            </label>
            {(['widthMm', 'heightMm', 'ppi'] as const).map((k) => (
              <label key={k}>
                {k}
                <input
                  type="number"
                  aria-label={'Coloring ' + k}
                  value={draft[k]}
                  onChange={(e) =>
                    change((d) => {
                      d[k] = +e.target.value;
                    })
                  }
                />
              </label>
            ))}
            {(['ageMin', 'ageMax', 'marginMm', 'minLineMm', 'minDetailMm'] as const).map((k) => (
              <label key={k}>
                {k}
                <input
                  type="number"
                  value={draft.profile[k]}
                  onChange={(e) =>
                    change((d) => {
                      d.profile[k] = +e.target.value;
                    })
                  }
                />
              </label>
            ))}
            <label>
              Detail
              <select
                value={draft.profile.detail}
                onChange={(e) =>
                  change((d) => {
                    d.profile.detail = e.target.value as 'simple' | 'medium' | 'detailed';
                  })
                }
              >
                {['simple', 'medium', 'detailed'].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label>
              Стороны
              <select
                value={draft.profile.sides}
                onChange={(e) =>
                  change((d) => {
                    d.profile.sides = e.target.value as 'one' | 'two';
                  })
                }
              >
                <option value="one">one</option>
                <option value="two">two</option>
              </select>
            </label>
            <label>
              Персонаж
              <input
                value={draft.profile.character}
                onChange={(e) =>
                  change((d) => {
                    d.profile.character = e.target.value;
                  })
                }
              />
            </label>
            <label>
              Инструкция
              <textarea
                value={draft.profile.instructions}
                onChange={(e) =>
                  change((d) => {
                    d.profile.instructions = e.target.value;
                  })
                }
              />
            </label>
            <button
              onClick={() =>
                change((d) => {
                  d.objects.push({
                    id: crypto.randomUUID(),
                    path: 'M 30 40 L 100 40 L 100 110 L 30 110 Z',
                    stroke: '#000000',
                    fill: 'none',
                    strokeMm: 0.5,
                    colorNumber: '',
                  });
                })
              }
            >
              Добавить контур
            </button>
            <table>
              <caption>Узлы и штрихи: редактирование SVG path</caption>
              <thead>
                <tr>
                  {['Path', 'Stroke', 'Fill', 'mm', 'Номер цвета', 'Ластик'].map((t) => (
                    <th key={t}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {draft.objects.map((o, i) => (
                  <tr key={o.id}>
                    {(['path', 'stroke', 'fill', 'strokeMm', 'colorNumber'] as const).map((k) => (
                      <td key={k}>
                        <input
                          aria-label={'Object ' + i + ' ' + k}
                          value={o[k]}
                          onChange={(e) =>
                            change((d) => {
                              const obj = d.objects[i]!;
                              if (k === 'strokeMm') obj[k] = +e.target.value;
                              else obj[k] = e.target.value;
                            })
                          }
                        />
                      </td>
                    ))}
                    <td>
                      <button
                        aria-label={'Стереть объект ' + i}
                        onClick={() =>
                          change((d) => {
                            d.objects.splice(i, 1);
                          })
                        }
                      >
                        Стереть
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button
              onClick={() =>
                change((d) => {
                  d.overlays.push({
                    id: crypto.randomUUID(),
                    assetVersionId: '',
                    x: 20,
                    y: 30,
                    width: 50,
                    height: 50,
                    opacity: 1,
                    alt: 'Референс',
                  });
                })
              }
            >
              Добавить raster overlay
            </button>
            {draft.overlays.map((o, i) => (
              <fieldset key={o.id}>
                <legend>Raster overlay {i + 1}</legend>
                <label>
                  Exact asset version
                  <input
                    value={o.assetVersionId}
                    onChange={(e) =>
                      change((d) => {
                        d.overlays[i]!.assetVersionId = e.target.value;
                      })
                    }
                  />
                </label>
                <label>
                  Alt
                  <input
                    value={o.alt}
                    onChange={(e) =>
                      change((d) => {
                        d.overlays[i]!.alt = e.target.value;
                      })
                    }
                  />
                </label>
                {(['x', 'y', 'width', 'height', 'opacity'] as const).map((k) => (
                  <label key={k}>
                    {k}
                    <input
                      type="number"
                      value={o[k]}
                      onChange={(e) =>
                        change((d) => {
                          d.overlays[i]![k] = +e.target.value;
                        })
                      }
                    />
                  </label>
                ))}
                <button
                  onClick={() =>
                    change((d) => {
                      d.overlays.splice(i, 1);
                    })
                  }
                >
                  Удалить overlay
                </button>
              </fieldset>
            ))}

            <svg
              role="img"
              aria-label="Векторная раскраска"
              viewBox={`0 0 ${draft.widthMm} ${draft.heightMm}`}
              width="420"
              style={{ background: 'white', maxWidth: '100%', border: '1px solid gray' }}
            >
              {draft.objects.map((o: VectorObject) => (
                <path
                  key={o.id}
                  d={o.path}
                  stroke={o.stroke}
                  strokeWidth={o.strokeMm}
                  fill={o.fill}
                />
              ))}
            </svg>
            <ul aria-label="Предпроверка раскраски">
              {issues.map((i, n) => (
                <li key={n}>
                  {i.code} {i.objectId}
                </li>
              ))}
            </ul>
            <label>
              Line-art quote ID
              <input value={quote} onChange={(e) => setQuote(e.target.value)} />
            </label>
            <label>
              Line-art source asset
              <input value={source} onChange={(e) => setSource(e.target.value)} />
            </label>
            <label>
              Line-art approved bible
              <input value={bible} onChange={(e) => setBible(e.target.value)} />
            </label>
            <button
              onClick={() =>
                void run(async () => {
                  const r = await textRequest(base + '/proposals', csrf, {
                    quoteId: quote,
                    sourceVersionId: source,
                    bibleVersionId: bible,
                    seed: 1,
                    document: { ...draft, objects: [], overlays: [] },
                  });
                  setJob(r.id);
                  setOpenedProposal('');
                  setMessage('Fake line-art job ' + r.id);
                })
              }
            >
              Создать Fake line-art proposal
            </button>
            <label>
              Line-art job ID
              <input
                value={job}
                onChange={(e) => {
                  setJob(e.target.value);
                  setOpenedProposal('');
                }}
              />
            </label>
            <button
              onClick={() =>
                void run(async () => {
                  const r = await textRequest(base + '/proposals/' + job, csrf);
                  if (r.result_id) {
                    await refresh();
                    await open(r.result_id);
                    setOpenedProposal(r.job_id);
                    setMessage('Fake proposed document; требуется review');
                  } else setMessage('Job ещё не создал результат');
                })
              }
            >
              Открыть line-art результат
            </button>
            <button
              disabled={openedProposal !== job}
              onClick={() =>
                void run(async () => {
                  await textRequest(base + '/proposals/' + job + '/decision', csrf, {
                    decision: 'accepted',
                    review: 'Manual review of opened result',
                  });
                  setMessage('Line-art review accepted');
                })
              }
            >
              Принять line-art после проверки
            </button>
            <button
              onClick={() =>
                void run(async () => {
                  const r = await textRequest(base, csrf, {
                    document: draft,
                    documentId: row.document_id,
                    expectedVersion: row.version,
                  });
                  await refresh();
                  await open(r.id);
                  setMessage('Раскраска сохранена v' + r.version);
                })
              }
            >
              Сохранить раскраску
            </button>
          </fieldset>
          <fieldset>
            <legend>Экспорт сохранённой раскраски</legend>
            <button
              onClick={() =>
                void run(async () => {
                  const r = await textRequest(base + '/' + row.id + '/svg', csrf);
                  download(r.svg);
                  setMessage('Скачана сохранённая версия');
                })
              }
            >
              Скачать safe SVG сохранённой версии
            </button>
            <label>
              Geometry review (approver)
              <input value={geometryReview} onChange={(e) => setGeometryReview(e.target.value)} />
            </label>
            {['svg', 'png', 'pdf'].map((format) => (
              <button
                key={format}
                onClick={() =>
                  void run(async () => {
                    const r = await textRequest(base + '/' + row.id + '/exports', csrf, {
                      format,
                      review: geometryReview,
                    });
                    setExportJob(r.id);
                    setMessage('Export queued ' + r.id);
                  })
                }
              >
                Экспорт coloring {format}
              </button>
            ))}
            <label>
              Coloring export job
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
                  const url = URL.createObjectURL(
                    new Blob([Uint8Array.from(atob(r.bytes), (c) => c.charCodeAt(0))]),
                  );
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'coloring.' + r.format;
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                })
              }
            >
              Скачать coloring artifact
            </button>
          </fieldset>
        </>
      )}
      <p role="status">{message}</p>
    </section>
  );
}
