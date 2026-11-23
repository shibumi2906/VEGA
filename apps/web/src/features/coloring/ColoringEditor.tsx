import { NativeRefinementPanel } from '../projects/NativeRefinementPanel';
import { operatorError, stateLabel } from '@vega/i18n';
import { ui } from '@vega/i18n';
import { useEffect, useState } from 'react';
import type { ColoringDocument, VectorObject } from '@vega/domain';
import { paperSizesMm } from '@vega/domain/releases/profiles';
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
      setMessage(operatorError(e));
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
    <section className="vega-studio" aria-label={ui('ui.deb1014c16ee')}>
      <h2>{ui('ui.e023a0c98279')}</h2>
      <button
        onClick={() =>
          void run(async () => {
            const r = await textRequest(base + '/create', csrf, {});
            await refresh();
            await open(r.id);
          })
        }
      >
        {ui('ui.b32a0101c641')}
      </button>
      <select
        aria-label={ui('ui.f0f29add4478')}
        value={row?.id ?? ''}
        onChange={(e) => void run(() => open(e.target.value))}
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
      {draft && row && (
        <>
          <fieldset disabled={!row.canEdit}>
            <legend>{ui('ui.48b70559f40d')}</legend>
            <label>
              Формат страницы раскраски
              <select
                value={
                  Object.entries(paperSizesMm).find(
                    ([, size]) => size.width === draft.widthMm && size.height === draft.heightMm,
                  )?.[0] ?? ''
                }
                onChange={(e) => {
                  const size = paperSizesMm[e.target.value as keyof typeof paperSizesMm];
                  if (!size) return;
                  change((d) => {
                    d.widthMm = size.width;
                    d.heightMm = size.height;
                  });
                  setMessage('Проверьте поля и положение контуров после смены формата.');
                }}
              >
                <option value="">Другой формат</option>
                <option value="A4">A4</option>
                <option value="A5">A5</option>
              </select>
            </label>
            <label>
              {ui('ui.805192bf6bf4')}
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
              {ui('ui.fb5f27d5457c')}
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
              {ui('ui.13df27ee2c61')}
              <select
                value={draft.profile.sides}
                onChange={(e) =>
                  change((d) => {
                    d.profile.sides = e.target.value as 'one' | 'two';
                  })
                }
              >
                <option value="one">{ui('ui.7692c3ad3540')}</option>
                <option value="two">{ui('ui.3fc4ccfe7458')}</option>
              </select>
            </label>
            <label>
              {ui('ui.3dd1cd10c9ad')}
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
              {ui('ui.b6dc320f8c16')}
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
              {ui('ui.de483772e52a')}
            </button>
            <table>
              <caption>{ui('ui.142db9f6f0b4')}</caption>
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
                        {ui('ui.ee88ff9f0c57')}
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
              {ui('ui.ffd69d6c80e5')}
            </button>
            {draft.overlays.map((o, i) => (
              <fieldset key={o.id}>
                <legend>
                  {ui('ui.98d41e864481')}
                  {i + 1}
                </legend>
                <label>
                  {ui('ui.210da9d1ebda')}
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
                  {ui('ui.c91da2e0203b')}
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
                  {ui('ui.103722cc1e2d')}
                </button>
              </fieldset>
            ))}

            <svg
              role="img"
              aria-label={ui('ui.d39b555d22a7')}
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
            <ul aria-label={ui('ui.49396c287335')}>
              {issues.map((i, n) => (
                <li key={n}>
                  {i.code} {i.objectId}
                </li>
              ))}
            </ul>
            <label>
              {ui('ui.5278de8776d1')}
              <input value={quote} onChange={(e) => setQuote(e.target.value)} />
            </label>
            <label>
              {ui('ui.797eedc76c9b')}
              <input value={source} onChange={(e) => setSource(e.target.value)} />
            </label>
            <label>
              {ui('ui.5a1ed18cc784')}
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
                  setMessage(ui('ui.ad7740afb3f2') + r.id);
                })
              }
            >
              {ui('ui.ff1fee21d145')}
            </button>
            <label>
              {ui('ui.ff566448b293')}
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
                    setMessage(ui('ui.b2d5b51aeb87'));
                  } else setMessage(ui('ui.6086046e77f8'));
                })
              }
            >
              {ui('ui.8c9040e581c1')}
            </button>
            <button
              disabled={openedProposal !== job}
              onClick={() =>
                void run(async () => {
                  await textRequest(base + '/proposals/' + job + '/decision', csrf, {
                    decision: 'accepted',
                    review: 'Manual review of opened result',
                  });
                  setMessage(ui('ui.7cb8d347bc3f'));
                })
              }
            >
              {ui('ui.21552deb64f8')}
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
                  setMessage(ui('ui.fe1dda977b0c') + r.version);
                })
              }
            >
              {ui('ui.da3657ea2794')}
            </button>
          </fieldset>
          <fieldset>
            <legend>{ui('ui.7410b6e0d184')}</legend>
            <button
              onClick={() =>
                void run(async () => {
                  const r = await textRequest(base + '/' + row.id + '/svg', csrf);
                  download(r.svg);
                  setMessage(ui('ui.18a06a8e3769'));
                })
              }
            >
              {ui('ui.ef39b7aee010')}
            </button>
            <label>
              {ui('ui.52e9b7150e59')}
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
                    setMessage(ui('ui.71ec34d006f2') + r.id);
                  })
                }
              >
                {ui('ui.8cdc36ef4428')}
                {format}
              </button>
            ))}
            <label>
              {ui('ui.a399c6c706b2')}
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
              {ui('ui.17c3585b8d54')}
            </button>
          </fieldset>
        </>
      )}
      <p role="status">{message}</p>
      {row && draft && (
        <NativeRefinementPanel
          key={row.document_id}
          projectId={projectId}
          csrf={csrf}
          sourceRef={{ kind: 'coloring', id: row.id }}
          currentDocument={draft}
          onSaved={async (ref) => {
            await open(ref.id);
            await refresh();
          }}
        />
      )}
    </section>
  );
}
