import { NativeRefinementPanel } from '../projects/NativeRefinementPanel';
import { operatorError, stateLabel } from '@vega/i18n';
import { ui } from '@vega/i18n';
import { SoundEditor, GagsEditor } from './CuesEditor';
import { useEffect, useState } from 'react';
import { directorTiming, type DirectorDocument, type DirectorShot } from '@vega/domain/director';
import { gridNavigate } from '@vega/ui';
import { textRequest, textBase } from '../collaboration/TextWorkspace';
export function DirectorTable({ projectId, csrf }: { projectId: string; csrf: string }) {
  const [exportId, setExportId] = useState(''),
    [exportFormat, setExportFormat] = useState('json');
  const [proposals, setProposals] = useState<{ job_id: string; state: string; decision: string }[]>(
      [],
    ),
    [comparison, setComparison] = useState<{
      job_id: string;
      stale: boolean;
      reason: string | null;
      result: DirectorDocument | null;
      decision: string;
    } | null>(null);
  const [works, setWorks] = useState<
      { workId: string; branchId: string; title: string; branchName?: string }[]
    >([]),
    [branchId, setWork] = useState(''),
    [document, setDocument] = useState<DirectorDocument | null>(null),
    [version, setVersion] = useState(0),
    [canEdit, setEdit] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  useEffect(() => {
    void textRequest(`/v1/projects/${projectId}/text-documents`, csrf)
      .then((r) => setWorks(r.items))
      .catch((e) => setError(operatorError(e)));
  }, [projectId, csrf]);
  const work = works.find((w) => w.branchId === branchId),
    base = work ? textBase({ projectId, ...work }) + '/director' : '';
  async function run(fn: () => Promise<void>) {
    setError('');
    setMessage('');
    try {
      await fn();
    } catch (e) {
      setError(operatorError(e));
    }
  }
  async function load(id: string) {
    setWork(id);
    setDocument(null);
    setEdit(false);
    setProposals([]);
    setComparison(null);
    setExportId('');
    const w = works.find((w) => w.branchId === id);
    if (!w) return;
    const path = textBase({ projectId, ...w });
    setEdit((await textRequest(path + '/director/permissions', csrf)).canEdit);
    try {
      const r = await textRequest(path + '/director', csrf);
      setDocument(r.document);
      setVersion(r.version);
    } catch (e) {
      if (!String(e).includes('DIRECTOR_NOT_FOUND')) throw e;
      const h = await textRequest(path + '/head', csrf);
      if (h.head) {
        const r = await textRequest(path + '/director/draft', csrf, { revisionId: h.head });
        setDocument(r.document);
        setVersion(0);
      }
    }
  }
  const update = (fn: (d: DirectorDocument) => void) => {
    if (document) {
      const d = structuredClone(document);
      fn(d);
      setDocument(d);
      setMessage('');
    }
  };
  let timing: ReturnType<typeof directorTiming> | null = null;
  try {
    if (document) timing = directorTiming(document);
  } catch {
    /* Cell values remain editable until corrected. */
  }
  const stringField = (label: string, value: string, onChange: (v: string) => void) => (
    <label>
      {label}
      <input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
  return (
    <section aria-label={ui('ui.d5b00089a37f')}>
      <h3>{ui('ui.d5b00089a37f')}</h3>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <label>
        {ui('ui.3822b9496c82')}
        <select value={branchId} onChange={(e) => void run(() => load(e.target.value))}>
          <option value="">{ui('ui.5214e44c6579')}</option>
          {works.map((w) => (
            <option key={w.branchId} value={w.branchId}>
              {w.title} · {w.branchName ?? w.branchId.slice(0, 8)}
            </option>
          ))}
        </select>
      </label>
      {document && (
        <>
          <p>
            {ui('ui.2dc5c93d333c')}
            {document.revisionId}
            {ui('ui.d8a22f78468d')}
            {document.source.revisionId}
            {ui('ui.ec9046398fc0')}
          </p>
          <p aria-label={ui('ui.e87c7064119d')}>
            {ui('ui.e420dd994483')}
            {document.targetMs}
            {ui('ui.44cffd9babf0')}
            {timing?.computedMs ?? 'ошибка'}
            {ui('ui.20249a0dcc95')}
          </p>
          <section aria-label={ui('ui.42cecb955d89')}>
            <label>
              {ui('ui.a987c38a70e5')}
              <select value={exportFormat} onChange={(e) => setExportFormat(e.target.value)}>
                {['docx', 'pdf', 'json', 'csv'].map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </label>
            <button
              disabled={version === 0}
              onClick={() =>
                void run(async () =>
                  setExportId(
                    (
                      await textRequest(base + '/exports', csrf, {
                        revisionId: document.revisionId,
                        format: exportFormat,
                      })
                    ).id,
                  ),
                )
              }
            >
              {ui('ui.049de5ae70f6')}
            </button>
            {exportId && (
              <button
                onClick={() =>
                  void run(async () => {
                    const result = await textRequest('/v1/director/exports/' + exportId, csrf);
                    if (!result.bytes) {
                      setMessage(ui('ui.74b29de477d6') + result.state);
                      return;
                    }
                    const bytes = Uint8Array.from(atob(result.bytes), (c) => c.charCodeAt(0)),
                      url = URL.createObjectURL(new Blob([bytes])),
                      link = globalThis.document.createElement('a');
                    link.href = url;
                    link.download = 'director-' + result.revisionId + '.' + result.format;
                    link.click();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                  })
                }
              >
                {ui('ui.478532b76c3b')}
              </button>
            )}
          </section>
          <section aria-label={ui('ui.3311eecd6455')}>
            <p>{ui('ui.abe16ededf68')}</p>
            <button
              disabled={!canEdit}
              onClick={() =>
                void run(async () => {
                  await textRequest(base + '/generate', csrf, {
                    revisionId: document.source.revisionId,
                  });
                  setMessage(ui('ui.1a4d8a3ff684'));
                })
              }
            >
              {ui('ui.14c2d4ad1eb9')}
            </button>
            <button
              onClick={() =>
                void run(async () =>
                  setProposals((await textRequest(base + '/proposals', csrf)).items),
                )
              }
            >
              {ui('ui.c24cd854af0f')}
            </button>
            {proposals.map((p) => (
              <button
                key={p.job_id}
                onClick={() =>
                  void run(async () =>
                    setComparison(await textRequest('/v1/director/proposals/' + p.job_id, csrf)),
                  )
                }
              >
                {stateLabel(p.state)} · {p.decision}
              </button>
            ))}
            {comparison && (
              <>
                <p>
                  {comparison.stale
                    ? 'Источник устарел: ' + comparison.reason
                    : 'Точная исходная редакция актуальна'}
                </p>
                {comparison.result?.scenes.map((s) => (
                  <article key={s.id}>
                    <h5>
                      {s.number}: {s.title}
                    </h5>
                    <p>
                      {s.summary} · {s.beat} · {s.function} · {s.characters.join(', ')}
                    </p>
                    {s.skipReason && <p>{s.skipReason}</p>}
                    <table>
                      <thead>
                        <tr>
                          <th>{ui('ui.0216bc169a55')}</th>
                          <th>{ui('ui.4d2c566cd888')}</th>
                          <th>{ui('ui.6b53aafe28bd')}</th>
                          <th>{ui('ui.6a40ca96136a')}</th>
                          <th>{ui('ui.ca37f1a7b98e')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {s.shots.map((shot) => (
                          <tr key={shot.id}>
                            <td>{shot.number}</td>
                            <td>
                              {shot.location} · {Object.values(shot.camera).join(' / ')}
                            </td>
                            <td>{shot.action}</td>
                            <td>{shot.sound.map((c) => c.text).join('; ')}</td>
                            <td>
                              {shot.startMs} + {shot.durationMs}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </article>
                ))}
                <button
                  disabled={
                    !canEdit ||
                    comparison.stale ||
                    !comparison.result ||
                    comparison.decision !== 'pending'
                  }
                  onClick={() =>
                    void run(async () => {
                      await textRequest(
                        '/v1/director/proposals/' + comparison.job_id + '/decision',
                        csrf,
                        { decision: 'accepted' },
                      );
                      setComparison(null);
                      const r = await textRequest(base, csrf);
                      setDocument(r.document);
                      setVersion(r.version);
                      setExportId('');
                      setProposals([]);
                      setComparison(null);
                    })
                  }
                >
                  {ui('ui.c1915af78972')}
                </button>
                <button
                  disabled={!canEdit || comparison.decision !== 'pending' || !comparison.result}
                  onClick={() =>
                    void run(async () => {
                      await textRequest(
                        '/v1/director/proposals/' + comparison.job_id + '/decision',
                        csrf,
                        { decision: 'rejected' },
                      );
                      setComparison(null);
                    })
                  }
                >
                  {ui('ui.d72d6c8a72ce')}
                </button>
              </>
            )}
          </section>
          <fieldset disabled={!canEdit} style={{ minWidth: 0 }}>
            {stringField('Название документа', document.title, (v) =>
              update((d) => {
                d.title = v;
              }),
            )}
            {stringField('Серия', document.episode, (v) =>
              update((d) => {
                d.episode = v;
              }),
            )}
            <label>
              {ui('ui.b6b380d0a373')}
              <input
                type="number"
                min="0"
                value={document.targetMs}
                onChange={(e) =>
                  update((d) => {
                    d.targetMs = Number(e.target.value);
                  })
                }
              />
            </label>
            <label>
              {ui('ui.c32a9b70353b')}
              <select
                value={document.transitionProfile}
                onChange={(e) =>
                  update((d) => {
                    d.transitionProfile = e.target.value as DirectorDocument['transitionProfile'];
                  })
                }
              >
                <option value="cuts">{ui('ui.ff41a9e86cd5')}</option>
                <option value="overlap">{ui('ui.38b163f9be7c')}</option>
              </select>
            </label>
            {stringField('Производственные заметки', document.productionNotes, (v) =>
              update((d) => {
                d.productionNotes = v;
              }),
            )}
            {document.scenes.map((scene, si) => (
              <section aria-label={'Сцена ' + scene.number} key={scene.id}>
                <h4>
                  {ui('ui.8905457d453b')}
                  {scene.number}
                </h4>
                {(
                  [
                    'number',
                    'title',
                    'summary',
                    'beat',
                    'function',
                    'timeOfDay',
                    'environment',
                    'skipReason',
                  ] as const
                ).map((key) => (
                  <span key={key}>
                    {stringField('Сцена ' + key, scene[key], (v) =>
                      update((d) => {
                        d.scenes[si]![key] = v;
                      }),
                    )}
                  </span>
                ))}
                {(['characters', 'arcs'] as const).map((key) => (
                  <span key={key}>
                    {stringField('Сцена ' + key, scene[key].join(', '), (v) =>
                      update((d) => {
                        d.scenes[si]![key] = v
                          .split(',')
                          .map((x) => x.trim())
                          .filter(Boolean);
                      }),
                    )}
                  </span>
                ))}
                <GagsEditor
                  value={scene.gags}
                  onChange={(value) =>
                    update((d) => {
                      d.scenes[si]!.gags = value;
                    })
                  }
                />
                <button
                  disabled={si === 0}
                  onClick={() =>
                    update((d) => {
                      const rows = d.scenes;
                      [rows[si - 1], rows[si]] = [rows[si]!, rows[si - 1]!];
                    })
                  }
                >
                  {ui('ui.9c370a5ea72b')}
                </button>
                <button
                  disabled={si === document.scenes.length - 1}
                  onClick={() =>
                    update((d) => {
                      const rows = d.scenes;
                      [rows[si + 1], rows[si]] = [rows[si]!, rows[si + 1]!];
                    })
                  }
                >
                  {ui('ui.acfb42e5c0ba')}
                </button>
                <div style={{ overflowX: 'auto' }}>
                  <table onKeyDown={gridNavigate}>
                    <caption>
                      {ui('ui.8c87255bfddb')}
                      {scene.number}
                    </caption>
                    <thead>
                      <tr>
                        {[
                          'Номер',
                          'Локация',
                          'Камера',
                          'Действие',
                          'Время ms',
                          'Звук',
                          'Персонажи / бит',
                          'Комментарий',
                          'Порядок',
                        ].map((x) => (
                          <th key={x}>{x}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {scene.shots.map((shot, ri) => {
                        const change = <K extends keyof DirectorShot>(
                          key: K,
                          value: DirectorShot[K],
                        ) =>
                          update((d) => {
                            d.scenes[si]!.shots[ri]![key] = value;
                          });
                        const cell = (column: number, child: React.ReactNode) => (
                          <td data-grid-cell data-row={ri} data-column={column}>
                            {child}
                          </td>
                        );
                        return (
                          <tr key={shot.id}>
                            {cell(
                              0,
                              stringField('Номер кадра', shot.number, (v) => change('number', v)),
                            )}
                            {cell(
                              1,
                              stringField('Локация', shot.location, (v) => change('location', v)),
                            )}
                            {cell(
                              2,
                              <>
                                {Object.entries(shot.camera).map(([key, val]) => (
                                  <span key={key}>
                                    {stringField('Камера ' + key, val, (v) =>
                                      change('camera', { ...shot.camera, [key]: v }),
                                    )}
                                  </span>
                                ))}
                              </>,
                            )}
                            {cell(
                              3,
                              stringField('Действие', shot.action, (v) => change('action', v)),
                            )}
                            {cell(
                              4,
                              <>
                                {(['startMs', 'durationMs', 'overlapMs'] as const).map((key) => (
                                  <label key={key}>
                                    {key}
                                    <input
                                      aria-label={key}
                                      type="number"
                                      min={key === 'durationMs' ? 1 : 0}
                                      value={shot[key]}
                                      onChange={(e) => change(key, Number(e.target.value))}
                                    />
                                  </label>
                                ))}
                                <span>
                                  {ui('ui.a844a48f6707')}
                                  {shot.startMs + shot.durationMs}
                                </span>
                                {(!timing || timing.issues.some((i) => i.shotId === shot.id)) && (
                                  <span role="alert">
                                    {timing?.issues
                                      .filter((i) => i.shotId === shot.id)
                                      .map((i) => i.code + ':' + i.field)
                                      .join(', ') ?? 'Некорректное время'}
                                  </span>
                                )}
                              </>,
                            )}
                            {cell(
                              5,
                              <SoundEditor
                                value={shot.sound}
                                durationMs={shot.durationMs}
                                onChange={(value) => change('sound', value)}
                              />,
                            )}
                            {cell(
                              6,
                              <>
                                {stringField('Персонажи', shot.characters.join(', '), (v) =>
                                  change(
                                    'characters',
                                    v
                                      .split(',')
                                      .map((x) => x.trim())
                                      .filter(Boolean),
                                  ),
                                )}
                                {stringField('Бит', shot.beat, (v) => change('beat', v))}
                              </>,
                            )}
                            {cell(
                              7,
                              stringField('Комментарий', shot.comments, (v) =>
                                change('comments', v),
                              ),
                            )}
                            {cell(
                              8,
                              <>
                                <button
                                  disabled={ri === 0}
                                  onClick={() =>
                                    update((d) => {
                                      const rows = d.scenes[si]!.shots;
                                      [rows[ri - 1], rows[ri]] = [rows[ri]!, rows[ri - 1]!];
                                    })
                                  }
                                >
                                  {ui('ui.357ccc3e75b9')}
                                </button>
                                <button
                                  disabled={ri === scene.shots.length - 1}
                                  onClick={() =>
                                    update((d) => {
                                      const rows = d.scenes[si]!.shots;
                                      [rows[ri + 1], rows[ri]] = [rows[ri]!, rows[ri + 1]!];
                                    })
                                  }
                                >
                                  {ui('ui.443c49da2a36')}
                                </button>
                              </>,
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
            <button
              disabled={!timing}
              onClick={() =>
                void run(async () => {
                  const r = await textRequest(base, csrf, { document, expectedVersion: version });
                  setDocument(r.document);
                  setVersion(r.version);
                  setMessage(ui('ui.ab8c86fe1db6'));
                })
              }
            >
              {ui('ui.8a3891d18f70')}
            </button>
          </fieldset>
        </>
      )}
      {work && document && version > 0 && (
        <NativeRefinementPanel
          key={branchId}
          projectId={projectId}
          csrf={csrf}
          sourceRef={{ kind: 'director', id: document.revisionId, workId: work.workId, branchId }}
          currentDocument={document}
          onSaved={async () => {
            const r = await textRequest(base, csrf);
            setDocument(r.document);
            setVersion(r.version);
            setExportId('');
            setProposals([]);
            setComparison(null);
          }}
        />
      )}
    </section>
  );
}
