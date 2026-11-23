import { NativeRefinementPanel } from '../projects/NativeRefinementPanel';
import { operatorError, stateLabel } from '@vega/i18n';
import { ui } from '@vega/i18n';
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
    <section className="vega-studio" aria-label={ui('ui.dbe7702ca7dd')}>
      <h2>{ui('ui.dbe7702ca7dd')}</h2>
      <select
        aria-label={ui('ui.b1e743a96ee1')}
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
        {ui('ui.508d0eb35f70')}
      </button>
      <select
        aria-label={ui('ui.2737364ed265')}
        value={row?.id ?? ''}
        onChange={(e) => void run(() => open(e.target.value))}
      >
        <option value="">{ui('ui.f9b66f1829e3')}</option>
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
            <legend>{ui('ui.5165c9d7edd8')}</legend>
            <label>
              {ui('ui.e14cd51f263f')}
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
              {ui('ui.37c00cf01fa7')}
              <select
                aria-label={ui('ui.37c00cf01fa7')}
                value={unit}
                onChange={(e) =>
                  change((d) => {
                    d.displayUnit = e.target.value as 'mm' | 'in';
                  })
                }
              >
                <option value="mm">{ui('ui.8fa1dddd5360')}</option>
                <option value="in">{ui('ui.582967534d0f')}</option>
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
              {ui('ui.cc4704c7e2dd')}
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
              {ui('ui.42365ea1c7b0')}
              <select
                value={draft.profile.icc}
                onChange={(e) =>
                  change((d) => {
                    d.profile.icc = e.target.value as 'sRGB' | 'CMYK';
                  })
                }
              >
                <option value="sRGB">{ui('ui.481174ff75e2')}</option>
                <option value="CMYK">{ui('ui.4b2342d6c7f8')}</option>
              </select>
            </label>
            <label>
              {ui('ui.30b90ac49b9a')}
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
              {ui('ui.923cbc16f89f')}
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
                  {mask}
                  {ui('ui.29d3f3cae15f')}
                  {unit})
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
              {ui('ui.c3dfde90fda6')}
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
                {ui('ui.54d9cbb7f542')}
                {kind}
                {ui('ui.2a5989327608')}
              </button>
            ))}
            {draft.objects.map((o, i) => (
              <fieldset key={o.id}>
                <legend>
                  {ui('ui.f7146ebfc862')}
                  {i + 1}
                </legend>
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
                  {ui('ui.987b7559583d')}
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
                  {ui('ui.64d0b3adcd2d')}
                  <select
                    value={o.font}
                    onChange={(e) =>
                      change((d) => {
                        d.objects[i]!.font = e.target.value as ProductObject['font'];
                      })
                    }
                  >
                    <option value="DroidSansMono">{ui('ui.ebb51706d99f')}</option>
                    <option value="NotoNaskhArabic">{ui('ui.ac44d5dbebc1')}</option>
                  </select>
                </label>
                <button
                  onClick={() =>
                    change((d) => {
                      d.objects.splice(i, 1);
                    })
                  }
                >
                  {ui('ui.1f53b92669d8')}
                </button>
              </fieldset>
            ))}
            <svg
              role="img"
              aria-label={ui('ui.95a3c02c47e6')}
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
            <ul aria-label={ui('ui.e5681edc5172')}>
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
                  setMessage(ui('ui.22457dadf5b9') + r.version);
                })
              }
            >
              {ui('ui.db8c0be7c4b5')}
            </button>
          </fieldset>
          <fieldset>
            <legend>{ui('ui.b1dc55031006')}</legend>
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
                  setMessage(ui('ui.09b908f2400f'));
                })
              }
            >
              {ui('ui.db5b082618db')}
            </button>
            {['svg', 'png', 'pdf'].map((format) => (
              <button
                key={format}
                onClick={() =>
                  void run(async () => {
                    const r = await textRequest(base + '/' + row.id + '/exports', csrf, { format });
                    setExportJob(r.id);
                    setMessage(ui('ui.16cb7efc931d') + r.id);
                  })
                }
              >
                {ui('ui.d0ab729d53d4')}
                {format}
              </button>
            ))}
            <label>
              {ui('ui.3d1f2a417d80')}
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
              {ui('ui.97c08ee7879d')}
            </button>
          </fieldset>
        </>
      )}
      <fieldset>
        <legend>{ui('ui.5e1c1c8cd0c1')}</legend>
        <label>
          {ui('ui.ce4857da7cd2')}
          <input value={source} onChange={(e) => setSource(e.target.value)} />
        </label>
        <label>
          {ui('ui.2b73fb8afcc8')}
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
          {ui('ui.b6b1a2a9a856')}
        </button>
        <label>
          {ui('ui.e47ef61763eb')}
          <input value={findingId} onChange={(e) => setFindingId(e.target.value)} />
        </label>
        <button
          onClick={() =>
            void run(async () =>
              setFinding(JSON.stringify(await textRequest(base + '/findings/' + findingId, csrf))),
            )
          }
        >
          {ui('ui.c45282de9159')}
        </button>
        <pre>{finding}</pre>
        <label>
          {ui('ui.5eabf7d78f46')}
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
                setMessage(ui('ui.14b797610945'));
              })
            }
          >
            {decision}
          </button>
        ))}
        <p>{ui('ui.d0ffd53705ca')}</p>
      </fieldset>
      <p role="status">{message}</p>
      {row && draft && (
        <NativeRefinementPanel
          key={row.document_id}
          projectId={projectId}
          csrf={csrf}
          sourceRef={{ kind: 'product', id: row.id }}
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
