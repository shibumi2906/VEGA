import { useEffect, useRef, useState } from 'react';
import { creativeDefaults, type NativeRef, type NativeField } from '@vega/domain/creative';
import { textRequest } from '../collaboration/TextWorkspace';
import { workflowError } from './creative-errors';
import { shortFormLocales } from '@vega/domain/short-form';

interface Source {
  ref: NativeRef;
  hash: string;
  headId: string;
  headHash: string;
  structureHash: string;
  workState?: string;
  fields: NativeField[];
  document: unknown;
}
interface History {
  proposals: {
    id: string;
    state: string;
    feedback: string;
    stale: boolean;
    resultRef: NativeRef | null;
    warnings: { factChecks: { claim: string; note: string }[]; assumptions: string[] };
    changes: { label: string; before: string; after: string }[];
  }[];
  requests: { id: string; state: string; error_code: string | null }[];
  versions: NativeRef[];
}
export function NativeRefinementPanel({
  projectId,
  csrf,
  sourceRef,
  dirty = false,
  currentDocument,
  lockToken,
  onSaved,
}: {
  projectId: string;
  csrf: string;
  sourceRef: NativeRef;
  dirty?: boolean;
  currentDocument?: unknown;
  lockToken?: string | undefined;
  onSaved: (ref: NativeRef) => Promise<void>;
}) {
  const base = `/v1/projects/${projectId}/creative/native`;
  const [open, setOpen] = useState(false),
    [source, setSource] = useState<Source | null>(null),
    [history, setHistory] = useState<History | null>(null);
  const [paths, setPaths] = useState<string[]>([]),
    [feedback, setFeedback] = useState(''),
    [search, setSearch] = useState('');
  const [style, setStyle] = useState<string>(creativeDefaults.style),
    [useExperience, setUseExperience] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [locale, setLocale] = useState<string>('ru');
  const [preview, setPreview] = useState<Source | null>(null);
  const attempt = useRef<{ body: string; key: string } | null>(null);
  const identity = JSON.stringify(sourceRef);
  async function refresh() {
    const s: Source = await textRequest(base + '/source', csrf, { ref: sourceRef });
    setSource(s);
    const h: History = await textRequest(base + '/history', csrf, { ref: sourceRef });
    setHistory(h);
    return h;
  }
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await work();
      await refresh();
    } catch (e) {
      setError(workflowError(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!open) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const h = await refresh();
        if (
          active &&
          h.requests.some((r) => ['queued', 'counting', 'sending', 'received'].includes(r.state))
        )
          timer = setTimeout(() => void poll(), 2000);
      } catch (e) {
        if (active) setError(workflowError(e));
      }
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, identity, busy]);
  useEffect(() => {
    setPaths([]);
    setPreview(null);
  }, [identity]);
  const visible =
    source?.fields
      .filter((f) => (f.label + ' ' + f.text).toLowerCase().includes(search.toLowerCase()))
      .slice(0, 200) ?? [];
  const stateBlocked = !!source?.workState && !['working', 'editing'].includes(source.workState);
  dirty =
    dirty ||
    !!(
      source &&
      currentDocument !== undefined &&
      stable(currentDocument) !== stable(source.document)
    );
  return (
    <details
      className="creative-details native-refinement"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>Доработать документ с ИИ</summary>
      {open && (
        <>
          <p>
            Выберите текстовые поля. Предложение сохраняет структуру, связи, размеры и тайминг.
            Принятие создаёт новую версию. Каждый запрос расходует общую квоту.
          </p>
          {dirty && (
            <p role="status">Сначала сохраните или отмените ручные изменения в редакторе.</p>
          )}
          {error && <p role="alert">{error}</p>}
          {source && stateBlocked && (
            <button
              disabled={busy || dirty}
              onClick={() =>
                void run(async () => {
                  const r = await textRequest(base + '/draft', csrf, {
                    ref: sourceRef,
                    expectedHash: source.hash,
                  });
                  await onSaved(r.ref);
                })
              }
            >
              Создать рабочую версию документа
            </button>
          )}
          <label>
            Найти поле
            <input disabled={busy} value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          <p>
            Выбрано {paths.length} из {source?.fields.length ?? 0}. За один запрос — до 60 полей.
            Показаны первые {visible.length} совпадений.
          </p>
          <button
            disabled={busy || dirty || visible.length > 60}
            onClick={() => setPaths(visible.map((f) => f.path))}
          >
            Выбрать показанные поля
          </button>
          <button disabled={busy} onClick={() => setPaths([])}>
            Снять выбор
          </button>
          <div className="native-field-list">
            {visible.map((f) => (
              <label key={f.path}>
                <input
                  type="checkbox"
                  checked={paths.includes(f.path)}
                  disabled={busy || dirty || (!paths.includes(f.path) && paths.length >= 60)}
                  onChange={(e) =>
                    setPaths(
                      e.target.checked ? [...paths, f.path] : paths.filter((p) => p !== f.path),
                    )
                  }
                />
                <strong>{f.label}</strong>
                <span>{f.text.slice(0, 300) || 'Пустое поле'}</span>
              </label>
            ))}
          </div>
          <label>
            Замечания к документу
            <textarea
              aria-label="Замечания к документу"
              value={feedback}
              disabled={busy}
              maxLength={4000}
              onChange={(e) => setFeedback(e.target.value)}
            />
          </label>
          <label>
            Подача документа
            <input
              value={style}
              disabled={busy}
              maxLength={2000}
              onChange={(e) => setStyle(e.target.value)}
            />
          </label>
          <label>
            Язык доработки
            <select
              aria-label="Язык доработки"
              value={locale}
              disabled={busy}
              onChange={(e) => setLocale(e.target.value)}
            >
              {shortFormLocales.map((l) => (
                <option key={l} value={l}>
                  {new Intl.DisplayNames(['ru'], { type: 'language' }).of(l)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={useExperience}
              disabled={busy}
              onChange={(e) => setUseExperience(e.target.checked)}
            />
            Учитывать редакторские правила проекта
          </label>
          <button
            disabled={
              busy ||
              dirty ||
              stateBlocked ||
              !source ||
              source.ref.id !== source.headId ||
              !paths.length ||
              !feedback.trim()
            }
            onClick={() =>
              void run(async () => {
                const body = {
                  operation: { ref: sourceRef, expectedHash: source!.hash, paths, feedback },
                  preferences: { locale, style, useExperience },
                };
                const encoded = JSON.stringify(body);
                if (attempt.current?.body !== encoded)
                  attempt.current = { body: encoded, key: crypto.randomUUID() };
                await textRequest(base + '/propose', csrf, {
                  ...body,
                  requestKey: attempt.current!.key,
                });
                attempt.current = null;
                setFeedback('');
              })
            }
          >
            Предложить изменения документа
          </button>
          {history?.requests
            .filter((r) => ['queued', 'counting', 'received'].includes(r.state))
            .map((r) => (
              <button
                key={r.id}
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await textRequest(
                      `/v1/projects/${projectId}/creative/${r.id}/resume`,
                      csrf,
                      {},
                    );
                  })
                }
              >
                Продолжить сохранённый запрос
              </button>
            ))}
          {history?.requests
            .filter((r) => ['failed', 'unknown'].includes(r.state))
            .map((r) => (
              <p role="status" key={r.id}>
                {r.state === 'unknown'
                  ? 'Исход доработки неизвестен, резерв сохранён.'
                  : 'Доработка не выполнена.'}{' '}
                {workflowError(r.error_code)} Автоматического платного повтора нет.
              </p>
            ))}
          {history?.proposals.map((p) => (
            <details key={p.id}>
              <summary>
                {p.feedback} ·{' '}
                {p.state === 'accepted'
                  ? 'Принято'
                  : p.state === 'rejected'
                    ? 'Отклонено'
                    : 'На рассмотрении'}
                {p.stale && p.state === 'proposed' ? ' · исходная версия изменилась' : ''}
              </summary>
              {p.changes.map((c, i) => (
                <section key={i}>
                  <h4>{c.label}</h4>
                  <div className="creative-comparison">
                    <div>
                      <strong>До</strong>
                      <pre>{c.before}</pre>
                    </div>
                    <div>
                      <strong>После</strong>
                      <pre>{c.after}</pre>
                    </div>
                  </div>
                </section>
              ))}
              {!!p.warnings?.factChecks?.length && (
                <div role="note">
                  <strong>Требует проверки</strong>
                  {p.warnings.factChecks.map((w, i) => (
                    <p key={i}>
                      {w.claim}: {w.note}
                    </p>
                  ))}
                </div>
              )}
              {p.warnings?.assumptions?.map((w, i) => (
                <p key={i}>Допущение: {w}</p>
              ))}
              {p.state === 'proposed' &&
                (['accepted', 'rejected'] as const).map((decision) => (
                  <button
                    key={decision}
                    disabled={
                      busy || dirty || (decision === 'accepted' && (p.stale || stateBlocked))
                    }
                    onClick={() =>
                      void run(async () => {
                        const r = await textRequest(base + '/decide', csrf, {
                          proposalId: p.id,
                          decision,
                          ...(lockToken ? { lockToken } : {}),
                        });
                        if (r.ref) await onSaved(r.ref);
                      })
                    }
                  >
                    {decision === 'accepted'
                      ? 'Принять изменения документа'
                      : 'Отклонить изменения документа'}
                  </button>
                ))}
            </details>
          ))}
          <label>
            История документа
            <select
              aria-label="История документа"
              value={preview?.ref.id ?? ''}
              onChange={(e) =>
                void run(async () => {
                  setPreview(
                    e.target.value
                      ? await textRequest(base + '/source', csrf, {
                          ref: { ...sourceRef, id: e.target.value },
                        })
                      : null,
                  );
                })
              }
            >
              <option value="">Выберите версию</option>
              {history?.versions.map((v, i) => (
                <option key={v.id} value={v.id}>
                  Версия {history.versions.length - i} · {v.id.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>
          {preview && (
            <>
              <p>
                Выбранная версия содержит {preview.fields.length} текстовых полей. Восстановление
                вернёт весь документ, включая его структуру и параметры, как новую рабочую версию.
              </p>
              {preview.structureHash !== source?.structureHash && (
                <p role="note">
                  Структура или параметры отличаются от текущей версии. Проверьте документ перед
                  восстановлением.
                </p>
              )}
              <details>
                <summary>Текст выбранной версии</summary>
                {preview.fields.map((f) => (
                  <div key={f.path}>
                    <strong>{f.label}</strong>
                    <pre>{f.text}</pre>
                  </div>
                ))}
              </details>
              <button
                disabled={busy || dirty || stateBlocked || preview.ref.id === source?.headId}
                onClick={() =>
                  void run(async () => {
                    const r = await textRequest(base + '/restore', csrf, {
                      ref: preview.ref,
                      expectedHash: source!.headHash,
                      expectedHead: source!.headId,
                      ...(lockToken ? { lockToken } : {}),
                    });
                    await onSaved(r.ref);
                    setPreview(null);
                  })
                }
              >
                Восстановить документ новой версией
              </button>
            </>
          )}
        </>
      )}
    </details>
  );
}
function stable(value: unknown) {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
      : item,
  );
}
