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
    <section className="vega-studio" aria-label="Учебный редактор">
      <h2>Учебные материалы</h2>
      <button
        onClick={() =>
          void run(async () => {
            const r = await textRequest(base + '/create', csrf, {});
            await refresh();
            await open(r.id);
          })
        }
      >
        Создать учебный документ
      </button>
      <select
        aria-label="Версия учебного документа"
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
      {row && draft && (
        <>
          <p>{row.approved ? 'Approved learner document' : 'Draft learner document'}</p>
          <fieldset>
            <legend>Экспорт утверждённой версии</legend>
            <select
              aria-label="Education export format"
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
              Learner export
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
                Teacher export
              </button>
            )}
            <label>
              Export job ID
              <input value={exportId} onChange={(e) => setExportId(e.target.value)} />
            </label>
            <button
              onClick={() =>
                void run(async () => {
                  const r = await textRequest(base + '/exports/' + exportId, csrf);
                  if (!r.bytes) {
                    setMessage(r.state);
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
              Скачать готовый экспорт
            </button>
          </fieldset>
          <fieldset disabled={!row.canEdit}>
            <legend>Learner document</legend>
            <label>
              Название учебного документа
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
              Формат
              <select
                aria-label="Учебный формат"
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
              Язык учебного материала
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
              Направление
              <select
                aria-label="Учебное направление"
                value={draft.direction}
                onChange={(e) =>
                  change((d) => {
                    d.direction = e.target.value as 'ltr' | 'rtl';
                  })
                }
              >
                <option>ltr</option>
                <option>rtl</option>
              </select>
            </label>
            <label>
              Образовательная цель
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
                <legend>Задание {i + 1}</legend>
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
                  Answer type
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
                  Choices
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
                    <legend>Критерий {j + 1}</legend>
                    <label>
                      Критерий проверки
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
                      Max points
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
                  Exact source refs JSON
                  <textarea
                    defaultValue={JSON.stringify(t.sources)}
                    onBlur={(e) => {
                      try {
                        const refs = JSON.parse(e.target.value);
                        change((d) => {
                          d.tasks[i]!.sources = refs;
                        });
                      } catch {
                        setMessage('Некорректные source refs');
                      }
                    }}
                  />
                </label>
                {t.illustrations.map((image, j) => (
                  <fieldset key={j}>
                    <legend>Иллюстрация {j + 1}</legend>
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
                  Добавить иллюстрацию
                </button>
                <button
                  disabled={i === 0}
                  onClick={() =>
                    change((d) => {
                      [d.tasks[i - 1], d.tasks[i]] = [d.tasks[i]!, d.tasks[i - 1]!];
                    })
                  }
                >
                  Задание выше
                </button>
                <button
                  onClick={() =>
                    change((d) => {
                      d.tasks.splice(i, 1);
                    })
                  }
                >
                  Удалить задание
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
              Добавить задание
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
                  setMessage('Учебный документ сохранён v' + r.version);
                })
              }
            >
              Сохранить учебный документ
            </button>
          </fieldset>
          <fieldset>
            <legend>Раздельные Fake generation jobs</legend>
            <label>
              Education quote ID
              <input value={quoteId} onChange={(e) => setQuoteId(e.target.value)} />
            </label>
            <label>
              Education audience
              <select
                aria-label="Education audience"
                value={audience}
                onChange={(e) => setAudience(e.target.value as 'learner' | 'teacher')}
              >
                <option value="learner">learner</option>
                {row.canTeacher && <option value="teacher">teacher key</option>}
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
                  setMessage('Fake ' + r.audience + ' job ' + r.id);
                })
              }
            >
              Создать education job
            </button>
            <label>
              Education job ID
              <input value={jobId} onChange={(e) => setJobId(e.target.value)} />
            </label>
            <button
              onClick={() =>
                void run(async () => {
                  const r = await textRequest(base + '/generation/' + jobId, csrf);
                  if (!r.result_id) {
                    setMessage('Job ещё не завершён');
                    return;
                  }
                  if (r.audience === 'teacher') {
                    const k = await textRequest(base + '/keys/' + r.result_id, csrf);
                    setKeyId(k.id);
                    setKeyText(JSON.stringify(k.document, null, 2));
                    setMessage('Открыт Fake teacher key; требуется проверка');
                  } else {
                    await refresh();
                    await open(r.result_id);
                    setMessage('Открыт отдельный Fake learner proposal');
                  }
                })
              }
            >
              Открыть education результат
            </button>
          </fieldset>
          <button onClick={() => void run(() => download(base + '/' + row.id + '/artifact'))}>
            Скачать learner JSON
          </button>
          {row.canTeacher && (
            <fieldset>
              <legend>Teacher key — отдельный доступ</legend>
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
                Новый отдельный teacher key
              </button>
              <label>
                Teacher key JSON
                <textarea
                  aria-label="Teacher key JSON"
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
                    setMessage('Teacher key сохранён отдельно');
                  })
                }
              >
                Сохранить teacher key
              </button>
              <label>
                Teacher key ID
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
                Открыть teacher key
              </button>
              <button
                onClick={() => void run(() => download(base + '/keys/' + keyId + '/artifact'))}
              >
                Скачать teacher JSON
              </button>
              <button
                onClick={() =>
                  void run(async () => {
                    await textRequest(base + '/' + row.id + '/approve', csrf, { hash: row.hash });
                    await open(row.id);
                    setMessage('Learner approved');
                  })
                }
              >
                Утвердить learner версию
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
                Проверить learner и key
              </button>
              <pre aria-label="Education validation issues">{validation}</pre>
            </fieldset>
          )}
        </>
      )}
      <p role="status">{message}</p>
    </section>
  );
}
