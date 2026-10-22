import { useEffect, useState } from 'react';
import type { ProductDocument, ProductKind, ProductObject } from '@vega/domain';
import { textRequest } from '../collaboration/TextWorkspace';
export function ProductsEditor({ projectId, csrf }: { projectId: string; csrf: string }) {
  const base = `/v1/projects/${projectId}/products`,
    [items, setItems] = useState<{ id: string; version: number; title: string }[]>([]),
    [row, setRow] = useState<{
      id: string;
      document_id: string;
      version: number;
      canEdit: boolean;
    } | null>(null),
    [draft, setDraft] = useState<ProductDocument | null>(null),
    [template, setTemplate] = useState<ProductKind>('poster'),
    [message, setMessage] = useState(''),
    [exportJob, setExportJob] = useState(''),
    [findingId, setFindingId] = useState(''),
    [source, setSource] = useState(''),
    [candidate, setCandidate] = useState(''),
    [finding, setFinding] = useState(''),
    [review, setReview] = useState(''),
    [issues, setIssues] = useState<{ code: string; objectId: string }[]>([]);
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
    setIssues(r.issues);
  }
  function change(fn: (d: ProductDocument) => void) {
    if (!draft) return;
    const d = structuredClone(draft);
    fn(d);
    setDraft(d);
  }
  const unit = draft?.displayUnit ?? 'mm',
    show = (n: number) => +(unit === 'in' ? n / 25.4 : n).toFixed(4),
    mm = (n: number) => (unit === 'in' ? n * 25.4 : n);
  return (
    <section className="vega-studio" aria-label="Производственные макеты">
      <h2>Производственные макеты</h2>
      <select
        aria-label="Шаблон изделия"
        value={template}
        onChange={(e) => setTemplate(e.target.value as ProductKind)}
      >
        {['cover', 'poster', 'clothing', 'mug', 'sticker', 'puzzle'].map((k) => (
          <option key={k}>{k}</option>
        ))}
      </select>
      <button
        onClick={() =>
          void run(async () => {
            const r = await textRequest(base + '/create', csrf, { template });
            await refresh();
            await open(r.id);
          })
        }
      >
        Создать flat template
      </button>
      <select
        aria-label="Версия макета"
        value={row?.id ?? ''}
        onChange={(e) => void run(() => open(e.target.value))}
      >
        <option value="">Открыть макет</option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.title} v{i.version}
          </option>
        ))}
      </select>
      {draft && row && (
        <>
          <fieldset disabled={!row.canEdit}>
            <legend>Flat production layout</legend>
            <label>
              Название макета
              <input
                value={draft.title}
                onChange={(e) =>
                  change((d) => {
                    d.title = e.target.value;
                  })
                }
              />
            </label>
            <label>
              Единицы
              <select
                aria-label="Единицы"
                value={unit}
                onChange={(e) =>
                  change((d) => {
                    d.displayUnit = e.target.value as 'mm' | 'in';
                  })
                }
              >
                <option>mm</option>
                <option>in</option>
              </select>
            </label>
            {(['widthMm', 'heightMm'] as const).map((k) => (
              <label key={k}>
                {k} ({unit})
                <input
                  type="number"
                  value={show(draft[k])}
                  onChange={(e) =>
                    change((d) => {
                      d[k] = mm(+e.target.value);
                    })
                  }
                />
              </label>
            ))}
            <label>
              PPI
              <input
                type="number"
                value={draft.profile.ppi}
                onChange={(e) =>
                  change((d) => {
                    d.profile.ppi = +e.target.value;
                  })
                }
              />
            </label>
            <label>
              ICC
              <select
                value={draft.profile.icc}
                onChange={(e) =>
                  change((d) => {
                    d.profile.icc = e.target.value as 'sRGB' | 'CMYK';
                  })
                }
              >
                <option>sRGB</option>
                <option>CMYK</option>
              </select>
            </label>
            <label>
              Явное зеркалирование
              <input
                type="checkbox"
                checked={draft.profile.mirror}
                onChange={(e) =>
                  change((d) => {
                    d.profile.mirror = e.target.checked;
                  })
                }
              />
            </label>
            <label>
              Bleed mm
              <input
                type="number"
                value={draft.profile.bleedMm}
                onChange={(e) =>
                  change((d) => {
                    d.profile.bleedMm = +e.target.value;
                  })
                }
              />
            </label>
            {(['trim', 'safe', 'print'] as const).map((mask) => (
              <fieldset key={mask}>
                <legend>
                  {mask} mask ({unit})
                </legend>
                {(['x', 'y', 'width', 'height'] as const).map((k) => (
                  <label key={k}>
                    {k}
                    <input
                      type="number"
                      value={show(draft.profile[mask][k])}
                      onChange={(e) =>
                        change((d) => {
                          d.profile[mask][k] = mm(+e.target.value);
                        })
                      }
                    />
                  </label>
                ))}
              </fieldset>
            ))}
            <label>
              Cut mask path
              <input
                value={draft.profile.cutPath}
                onChange={(e) =>
                  change((d) => {
                    d.profile.cutPath = e.target.value;
                  })
                }
              />
            </label>
            {(['path', 'image', 'text'] as const).map((kind) => (
              <button
                key={kind}
                onClick={() =>
                  change((d) => {
                    d.objects.push({
                      id: crypto.randomUUID(),
                      kind,
                      x: 20,
                      y: 25,
                      width: 70,
                      height: 50,
                      path: 'M 0 0 L 70 0 L 70 50 L 0 50 Z',
                      text: 'VEGA',
                      font: 'DroidSansMono',
                      fontSizeMm: 5,
                      fill: '#19558c',
                      stroke: '#000000',
                      strokeMm: 0.5,
                      assetVersionId: null,
                      alt: 'Original resource',
                    });
                  })
                }
              >
                Добавить {kind} object
              </button>
            ))}
            {draft.objects.map((o, i) => (
              <fieldset key={o.id}>
                <legend>Объект {i + 1}</legend>
                {(['x', 'y', 'width', 'height', 'fontSizeMm', 'strokeMm'] as const).map((k) => (
                  <label key={k}>
                    {k}
                    <input
                      type="number"
                      value={o[k]}
                      onChange={(e) =>
                        change((d) => {
                          d.objects[i]![k] = +e.target.value;
                        })
                      }
                    />
                  </label>
                ))}
                {(['path', 'text', 'fill', 'stroke', 'alt'] as const).map((k) => (
                  <label key={k}>
                    {k}
                    <input
                      aria-label={'Product ' + i + ' ' + k}
                      value={o[k]}
                      onChange={(e) =>
                        change((d) => {
                          d.objects[i]![k] = e.target.value;
                        })
                      }
                    />
                  </label>
                ))}
                <label>
                  Asset version
                  <input
                    value={o.assetVersionId ?? ''}
                    onChange={(e) =>
                      change((d) => {
                        d.objects[i]!.assetVersionId = e.target.value || null;
                      })
                    }
                  />
                </label>
                <label>
                  Font
                  <select
                    value={o.font}
                    onChange={(e) =>
                      change((d) => {
                        d.objects[i]!.font = e.target.value as ProductObject['font'];
                      })
                    }
                  >
                    <option>DroidSansMono</option>
                    <option>NotoNaskhArabic</option>
                  </select>
                </label>
                <button
                  onClick={() =>
                    change((d) => {
                      d.objects.splice(i, 1);
                    })
                  }
                >
                  Удалить product object
                </button>
              </fieldset>
            ))}
            <svg
              role="img"
              aria-label="Плоский макет"
              viewBox={`0 0 ${draft.widthMm} ${draft.heightMm}`}
              width="420"
              style={{ border: '1px solid gray', background: 'white', maxWidth: '100%' }}
            >
              {(['trim', 'safe', 'print'] as const).map((k, i) => (
                <rect
                  key={k}
                  {...draft.profile[k]}
                  fill="none"
                  stroke={['gray', 'green', 'blue'][i]}
                  strokeWidth=".4"
                />
              ))}
              {draft.objects.map((o) => (
                <g key={o.id} transform={`translate(${o.x} ${o.y})`}>
                  {o.kind === 'path' ? (
                    <path d={o.path} fill={o.fill} stroke={o.stroke} strokeWidth={o.strokeMm} />
                  ) : (
                    <rect width={o.width} height={o.height} fill="none" stroke="black" />
                  )}
                </g>
              ))}
            </svg>
            <ul aria-label="Проверка print area">
              {issues.map((i, n) => (
                <li key={n}>
                  {i.code} {i.objectId}
                </li>
              ))}
            </ul>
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
                  setMessage('Макет сохранён v' + r.version);
                })
              }
            >
              Сохранить макет
            </button>
          </fieldset>
          <fieldset>
            <legend>Экспорт сохранённого макета</legend>
            <button
              onClick={() =>
                void run(async () => {
                  const r = await textRequest(base + '/' + row.id + '/mockup', csrf);
                  if (r.artifactType !== 'mockup' || r.productionEligible !== false)
                    throw new Error('Wrong artifact');
                  const url = URL.createObjectURL(new Blob([r.svg], { type: r.mime }));
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'mockup-not-production.svg';
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                  setMessage('MOCKUP — не производственный файл');
                })
              }
            >
              Скачать отдельный mockup
            </button>
            {['svg', 'png', 'pdf'].map((format) => (
              <button
                key={format}
                onClick={() =>
                  void run(async () => {
                    const r = await textRequest(base + '/' + row.id + '/exports', csrf, { format });
                    setExportJob(r.id);
                    setMessage('Production queued ' + r.id);
                  })
                }
              >
                Экспорт production {format}
              </button>
            ))}
            <label>
              Production export job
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
                  if (r.toolchain?.manifest?.artifactType !== 'production')
                    throw new Error('Production artifact required');
                  const url = URL.createObjectURL(
                    new Blob([Uint8Array.from(atob(r.bytes), (c) => c.charCodeAt(0))]),
                  );
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'production.' + r.format;
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                })
              }
            >
              Скачать production artifact
            </button>
          </fieldset>
        </>
      )}
      <fieldset>
        <legend>Внутреннее сравнение ресурсов</legend>
        <label>
          Source asset version
          <input value={source} onChange={(e) => setSource(e.target.value)} />
        </label>
        <label>
          Candidate asset version
          <input value={candidate} onChange={(e) => setCandidate(e.target.value)} />
        </label>
        <button
          onClick={() =>
            void run(async () => {
              const r = await textRequest(base + '/findings', csrf, {
                sourceVersionId: source,
                candidateVersionId: candidate,
              });
              setFindingId(r.id);
              setFinding(JSON.stringify(r));
            })
          }
        >
          Сравнить выбранные ресурсы
        </button>
        <label>
          Finding ID
          <input value={findingId} onChange={(e) => setFindingId(e.target.value)} />
        </label>
        <button
          onClick={() =>
            void run(async () =>
              setFinding(JSON.stringify(await textRequest(base + '/findings/' + findingId, csrf))),
            )
          }
        >
          Открыть finding
        </button>
        <pre>{finding}</pre>
        <label>
          Комментарий проверки
          <input value={review} onChange={(e) => setReview(e.target.value)} />
        </label>
        {['similar', 'different', 'uncertain'].map((decision) => (
          <button
            key={decision}
            onClick={() =>
              void run(async () => {
                await textRequest(base + '/findings/' + findingId + '/reviews', csrf, {
                  decision,
                  notes: review,
                });
                setMessage('Manual review saved; юридического заключения нет');
              })
            }
          >
            {decision}
          </button>
        ))}
        <p>
          Локальный pixel fingerprint; не юридическое заключение. Внешний мониторинг и уведомления
          не запускаются.
        </p>
      </fieldset>
      <p role="status">{message}</p>
    </section>
  );
}
