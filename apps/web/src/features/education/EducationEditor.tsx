import { NativeRefinementPanel } from '../projects/NativeRefinementPanel';
import { operatorError, stateLabel } from '@vega/i18n';
import { ui } from '@vega/i18n';
import { useEffect, useState } from 'react';
import type { LearnerDocument, EducationTask } from '@vega/domain';
import { textRequest } from '../collaboration/TextWorkspace';
export function EducationEditor({ projectId, csrf }: { projectId: string; csrf: string }) {
  const base = `/v1/projects/${projectId}/education`,
    [items, setItems] = useState<{ id: string; version: number; title: string }[]>([]),
    [row, setRow] = useState<{
      id: string;
      document_id: string;
      version: number;
      hash: string;
      canEdit: boolean;
      canTeacher: boolean;
      approved: boolean;
    } | null>(null),
    [draft, setDraft] = useState<LearnerDocument | null>(null),
    [message, setMessage] = useState(''),
    [keyText, setKeyText] = useState(''),
    [keyId, setKeyId] = useState(''),
    [jobId, setJobId] = useState(''),
    [quoteId, setQuoteId] = useState(''),
    [audience, setAudience] = useState<'learner' | 'teacher'>('learner'),
    [validation, setValidation] = useState('');
  const [exportId, setExportId] = useState('');
  const [exportFormat, setExportFormat] = useState('pdf');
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
    setKeyText('');
    setKeyId('');
  }
  function change(fn: (d: LearnerDocument) => void) {
    if (!draft) return;
    const d = structuredClone(draft);
    fn(d);
    setDraft(d);
  }
  async function download(path: string) {
    const r = await textRequest(path, csrf),
      url = URL.createObjectURL(
        new Blob([Uint8Array.from(atob(r.bytes), (c) => c.charCodeAt(0))], { type: r.mime }),
      );
    const a = document.createElement('a');
    a.href = url;
    a.download = r.artifactType + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="vega-studio" aria-label={ui('ui.8bc0e2e68131')}>
      <h2>{ui('ui.78ec173eab2c')}</h2>
      <button
        onClick={() =>
          void run(async () => {
            const r = await textRequest(base + '/create', csrf, {});
            await refresh();
            await open(r.id);
          })
        }
      >
        {ui('ui.bd327cdb6236')}
      </button>
      <select
        aria-label={ui('ui.000ded0ac1f1')}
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
      {row && draft && (
        <>
          <p>{row.approved ? 'Approved learner document' : 'Draft learner document'}</p>
          <fieldset>
            <legend>{ui('ui.0b3604001f6f')}</legend>
            <select
              aria-label={ui('ui.0d0d4ec459e6')}
              value={exportFormat}
              onChange={(e) => setExportFormat(e.target.value)}
            >
              {['pdf', 'docx', 'json'].map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
            <button
              onClick={() =>
                void run(async () =>
                  setExportId(
                    (
                      await textRequest(base + '/' + row.id + '/exports', csrf, {
                        audience: 'learner',
                        format: exportFormat,
                      })
                    ).id,
                  ),
                )
              }
            >
              {ui('ui.158a78c988ee')}
            </button>
            {row.canTeacher && (
              <button
                onClick={() =>
                  void run(async () =>
                    setExportId(
                      (
                        await textRequest(base + '/' + keyId + '/exports', csrf, {
                          audience: 'teacher',
                          format: exportFormat,
                        })
                      ).id,
                    ),
                  )
                }
              >
                {ui('ui.aa3e03b3cedf')}
              </button>
            )}
            <label>
              {ui('ui.7fdb5e74e5f6')}
              <input value={exportId} onChange={(e) => setExportId(e.target.value)} />
            </label>
            <button
              onClick={() =>
                void run(async () => {
                  const r = await textRequest(base + '/exports/' + exportId, csrf);
                  if (!r.bytes) {
                    setMessage(stateLabel(r.state));
                    return;
                  }
                  const url = URL.createObjectURL(
                    new Blob([Uint8Array.from(atob(r.bytes), (c) => c.charCodeAt(0))]),
                  );
                  const a = document.createElement('a');
                  a.href = url;
                  a.download =
                    (r.toolchain?.manifest?.kind ?? 'education') + '-' + r.id + '.' + r.format;
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                })
              }
            >
              {ui('ui.478532b76c3b')}
            </button>
          </fieldset>
          <fieldset disabled={!row.canEdit}>
            <legend>{ui('ui.f5f729f0c499')}</legend>
            <label>
              {ui('ui.ee7ed7ac1624')}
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
              {ui('ui.63fdd980cf43')}
              <select
                aria-label={ui('ui.725590869be8')}
                value={draft.format}
                onChange={(e) =>
                  change((d) => {
                    d.format = e.target.value as LearnerDocument['format'];
                  })
                }
              >
                {['workbook', 'cards', 'test', 'lesson'].map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </label>
            <label>
              {ui('ui.30336945b059')}
              <input
                value={draft.language}
                onChange={(e) =>
                  change((d) => {
                    d.language = e.target.value;
                  })
                }
              />
            </label>
            <label>
              {ui('ui.bc0c40581492')}
              <select
                aria-label={ui('ui.2d2a5d7f7920')}
                value={draft.direction}
                onChange={(e) =>
                  change((d) => {
                    d.direction = e.target.value as 'ltr' | 'rtl';
                  })
                }
              >
                <option value="ltr">{ui('ui.9422b24d2f1f')}</option>
                <option value="rtl">{ui('ui.09317fe22ca2')}</option>
              </select>
            </label>
            <label>
              {ui('ui.f707c3c23b64')}
              <textarea
                value={draft.goal}
                onChange={(e) =>
                  change((d) => {
                    d.goal = e.target.value;
                  })
                }
              />
            </label>
            {(['ageMin', 'ageMax'] as const).map((k) => (
              <label key={k}>
                {k}
                <input
                  type="number"
                  value={draft[k]}
                  onChange={(e) =>
                    change((d) => {
                      d[k] = +e.target.value;
                    })
                  }
                />
              </label>
            ))}
            {draft.tasks.map((t, i) => (
              <fieldset key={row.id + t.id}>
                <legend>
                  {ui('ui.ef765dd31f10')}
                  {i + 1}
                </legend>
                {(['title', 'prompt', 'goal'] as const).map((k) => (
                  <label key={k}>
                    {k}
                    <textarea
                      aria-label={'Task ' + i + ' ' + k}
                      dir={draft.direction}
                      value={t[k]}
                      onChange={(e) =>
                        change((d) => {
                          d.tasks[i]![k] = e.target.value;
                        })
                      }
                    />
                  </label>
                ))}
                {(['difficulty', 'timeMinutes'] as const).map((k) => (
                  <label key={k}>
                    {k}
                    <input
                      type="number"
                      value={t[k]}
                      onChange={(e) =>
                        change((d) => {
                          d.tasks[i]![k] = +e.target.value;
                        })
                      }
                    />
                  </label>
                ))}
                <label>
                  {ui('ui.aff0f8d31217')}
                  <select
                    value={t.answerType}
                    onChange={(e) =>
                      change((d) => {
                        d.tasks[i]!.answerType = e.target.value as EducationTask['answerType'];
                      })
                    }
                  >
                    {['short', 'choice', 'drawing', 'activity'].map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                </label>
                <label>
                  {ui('ui.2f75b64ac916')}
                  <textarea
                    value={t.choices.join('\n')}
                    onChange={(e) =>
                      change((d) => {
                        d.tasks[i]!.choices = e.target.value.split('\n');
                      })
                    }
                  />
                </label>
                {t.rubric.map((r, j) => (
                  <fieldset key={r.id}>
                    <legend>
                      {ui('ui.41303d90962c')}
                      {j + 1}
                    </legend>
                    <label>
                      {ui('ui.5e12ada91d1a')}
                      <input
                        aria-label={'Rubric ' + i + ' ' + j}
                        value={r.criterion}
                        onChange={(e) =>
                          change((d) => {
                            d.tasks[i]!.rubric[j]!.criterion = e.target.value;
                          })
                        }
                      />
                    </label>
                    <label>
                      {ui('ui.d94bb33b9977')}
                      <input
                        type="number"
                        value={r.maxPoints}
                        onChange={(e) =>
                          change((d) => {
                            d.tasks[i]!.rubric[j]!.maxPoints = +e.target.value;
                          })
                        }
                      />
                    </label>
                  </fieldset>
                ))}
                <label>
                  {ui('ui.9f32c3245709')}
                  <textarea
                    defaultValue={JSON.stringify(t.sources)}
                    onBlur={(e) => {
                      try {
                        const refs = JSON.parse(e.target.value);
                        change((d) => {
                          d.tasks[i]!.sources = refs;
                        });
                      } catch {
                        setMessage(ui('ui.e908d7224b05'));
                      }
                    }}
                  />
                </label>
                {t.illustrations.map((image, j) => (
                  <fieldset key={j}>
                    <legend>
                      {ui('ui.b5f0ad17500f')}
                      {j + 1}
                    </legend>
                    {(['assetVersionId', 'alt', 'caption'] as const).map((k) => (
                      <label key={k}>
                        {k}
                        <input
                          value={image[k]}
                          onChange={(e) =>
                            change((d) => {
                              d.tasks[i]!.illustrations[j]![k] = e.target.value;
                            })
                          }
                        />
                      </label>
                    ))}
                  </fieldset>
                ))}
                <button
                  onClick={() =>
                    change((d) => {
                      d.tasks[i]!.illustrations.push({
                        assetVersionId: '',
                        alt: 'Описание иллюстрации',
                        caption: '',
                      });
                    })
                  }
                >
                  {ui('ui.17b8dcd59b94')}
                </button>
                <button
                  disabled={i === 0}
                  onClick={() =>
                    change((d) => {
                      [d.tasks[i - 1], d.tasks[i]] = [d.tasks[i]!, d.tasks[i - 1]!];
                    })
                  }
                >
                  {ui('ui.3e6349e1433c')}
                </button>
                <button
                  onClick={() =>
                    change((d) => {
                      d.tasks.splice(i, 1);
                    })
                  }
                >
                  {ui('ui.e49eaaa488ad')}
                </button>
              </fieldset>
            ))}
            <button
              onClick={() =>
                change((d) => {
                  const old = d.tasks[0];
                  if (!old) return;
                  d.tasks.push({
                    ...structuredClone(old),
                    id: crypto.randomUUID(),
                    title: 'Новое задание',
                    rubric: old.rubric.map((r) => ({ ...r, id: crypto.randomUUID() })),
                  });
                })
              }
            >
              {ui('ui.5259a2961c9e')}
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
                  setMessage(ui('ui.ef0dfde66628') + r.version);
                })
              }
            >
              {ui('ui.d9b71d2b31dc')}
            </button>
          </fieldset>
          <fieldset>
            <legend>{ui('ui.bd56f4b348ef')}</legend>
            <label>
              {ui('ui.71e8e3a0100c')}
              <input value={quoteId} onChange={(e) => setQuoteId(e.target.value)} />
            </label>
            <label>
              {ui('ui.d70b77fc5831')}
              <select
                aria-label={ui('ui.d70b77fc5831')}
                value={audience}
                onChange={(e) => setAudience(e.target.value as 'learner' | 'teacher')}
              >
                <option value="learner">{ui('ui.1210f10c3412')}</option>
                {row.canTeacher && <option value="teacher">{ui('ui.6597ebc04eda')}</option>}
              </select>
            </label>
            <button
              onClick={() =>
                void run(async () => {
                  const r = await textRequest(base + '/generation', csrf, {
                    learnerRevisionId: row.id,
                    quoteId,
                    audience,
                  });
                  setJobId(r.id);
                  setMessage(ui('ui.70e96b6b37b4') + r.audience + ui('ui.a8688472f129') + r.id);
                })
              }
            >
              {ui('ui.bd2986f84ea6')}
            </button>
            <label>
              {ui('ui.69e3f1109026')}
              <input value={jobId} onChange={(e) => setJobId(e.target.value)} />
            </label>
            <button
              onClick={() =>
                void run(async () => {
                  const r = await textRequest(base + '/generation/' + jobId, csrf);
                  if (!r.result_id) {
                    setMessage(ui('ui.d624b801c9bd'));
                    return;
                  }
                  if (r.audience === 'teacher') {
                    const k = await textRequest(base + '/keys/' + r.result_id, csrf);
                    setKeyId(k.id);
                    setKeyText(JSON.stringify(k.document, null, 2));
                    setMessage(ui('ui.3b3a02ede51c'));
                  } else {
                    await refresh();
                    await open(r.result_id);
                    setMessage(ui('ui.d8cf1f952024'));
                  }
                })
              }
            >
              {ui('ui.df2613210383')}
            </button>
          </fieldset>
          <button onClick={() => void run(() => download(base + '/' + row.id + '/artifact'))}>
            {ui('ui.dcb97aa00e85')}
          </button>
          {row.canTeacher && (
            <fieldset>
              <legend>{ui('ui.ca363f9c96ae')}</legend>
              <button
                onClick={() =>
                  setKeyText(
                    JSON.stringify(
                      {
                        schemaVersion: 1,
                        learnerRevisionId: row.id,
                        learnerHash: row.hash,
                        answers: draft.tasks.flatMap((t) =>
                          t.rubric.map((r) => ({
                            taskId: t.id,
                            answer: 'Введите ответ',
                            explanation: 'Обоснование',
                            rubricId: r.id,
                            points: r.maxPoints,
                          })),
                        ),
                      },
                      null,
                      2,
                    ),
                  )
                }
              >
                {ui('ui.b4853b123809')}
              </button>
              <label>
                {ui('ui.bdfb5630ed8e')}
                <textarea
                  aria-label={ui('ui.bdfb5630ed8e')}
                  value={keyText}
                  onChange={(e) => setKeyText(e.target.value)}
                />
              </label>
              <button
                onClick={() =>
                  void run(async () => {
                    const r = await textRequest(base + '/keys', csrf, {
                      document: JSON.parse(keyText),
                    });
                    setKeyId(r.id);
                    setMessage(ui('ui.c5787f6591b4'));
                  })
                }
              >
                {ui('ui.526ab89a044b')}
              </button>
              <label>
                {ui('ui.09861829aa06')}
                <input value={keyId} onChange={(e) => setKeyId(e.target.value)} />
              </label>
              <button
                onClick={() =>
                  void run(async () =>
                    setKeyText(
                      JSON.stringify(
                        (await textRequest(base + '/keys/' + keyId, csrf)).document,
                        null,
                        2,
                      ),
                    ),
                  )
                }
              >
                {ui('ui.34fad53bd5a7')}
              </button>
              <button
                onClick={() => void run(() => download(base + '/keys/' + keyId + '/artifact'))}
              >
                {ui('ui.3b7acb7d02cb')}
              </button>
              <button
                onClick={() =>
                  void run(async () => {
                    await textRequest(base + '/' + row.id + '/approve', csrf, { hash: row.hash });
                    await open(row.id);
                    setMessage(ui('ui.3e98e2918192'));
                  })
                }
              >
                {ui('ui.fd99006643e5')}
              </button>
              <button
                onClick={() =>
                  void run(async () => {
                    const r = await textRequest(base + '/validate', csrf, {
                      learner: draft,
                      key: JSON.parse(keyText),
                      learnerRevisionId: row.id,
                      learnerHash: row.hash,
                    });
                    setValidation(JSON.stringify(r.issues, null, 2));
                  })
                }
              >
                {ui('ui.65008706e0b0')}
              </button>
              <pre aria-label={ui('ui.e541b72a1cc6')}>{validation}</pre>
            </fieldset>
          )}
        </>
      )}
      <p role="status">{message}</p>
      {row && draft && (
        <NativeRefinementPanel
          key={row.document_id}
          projectId={projectId}
          csrf={csrf}
          sourceRef={{ kind: 'education', id: row.id }}
          currentDocument={draft}
          onSaved={async (ref) => {
            await open(ref.id);
            await refresh();
          }}
        />
      )}
      {row?.canTeacher && keyId && (
        <NativeRefinementPanel
          key={row.document_id + 'teacher'}
          projectId={projectId}
          csrf={csrf}
          sourceRef={{ kind: 'teacher', id: keyId }}
          currentDocument={parsedKey(keyText)}
          onSaved={async (ref) => {
            const k = await textRequest(base + '/keys/' + ref.id, csrf);
            setKeyId(k.id);
            setKeyText(JSON.stringify(k.document, null, 2));
          }}
        />
      )}
    </section>
  );
}

function parsedKey(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
