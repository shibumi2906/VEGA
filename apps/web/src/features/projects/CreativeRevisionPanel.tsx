import { useEffect, useRef, useState } from 'react';
import type { CreativeInput, CreativeFormat, CreativeContext } from '@vega/domain/creative';
import { textRequest } from '../collaboration/TextWorkspace';
import { workflowError } from './creative-errors';

export interface EditableArtifact {
  workId: string;
  revisionId: string;
  text: string;
  format: CreativeFormat;
  sourceNodeId?: string;
  workState?: string;
  workVersion?: number;
  hash?: string;
  brief?: CreativeInput;
  context?: CreativeContext;
  contextStale?: boolean;
  contextReviewed?: boolean;
}
interface History {
  revisions: { id: string; created_at: string; text: string }[];
  proposals: {
    id: string;
    state: string;
    before_text: string;
    after_text: string;
    feedback: string;
    result_revision: string | null;
  }[];
  requests: { id: string; state: string; error_code: string | null; input: CreativeInput }[];
}
export function CreativeRevisionPanel({
  projectId,
  requestId,
  csrf,
  input,
  artifact,
  disabled,
  onChange,
  onDirtyChange,
}: {
  projectId: string;
  requestId: string;
  csrf: string;
  input: CreativeInput;
  artifact: EditableArtifact;
  disabled: boolean;
  onChange: () => Promise<void>;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const base = `/v1/projects/${projectId}/creative/${requestId}/artifacts/${artifact.workId}`;
  const [open, setOpen] = useState(false),
    [history, setHistory] = useState<History | null>(null);
  const [brief, setBrief] = useState(artifact.brief ?? input),
    [feedback, setFeedback] = useState('');
  const [selection, setSelection] = useState<{ start: number; end: number } | undefined>();
  const [selectedRevision, setSelectedRevision] = useState('');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const attempt = useRef<{ body: string; key: string } | null>(null);
  const [reviewReason, setReviewReason] = useState('');
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) setBrief(artifact.brief ?? input);
  }, [artifact.revisionId]);
  useEffect(() => {
    onDirtyChange(dirty || busy);
    return () => onDirtyChange(false);
  }, [dirty, busy, onDirtyChange]);
  async function refresh() {
    const h: History = await textRequest(base + '/history', csrf);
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
        const h: History = await textRequest(base + '/history', csrf);
        if (!active) return;
        setHistory(h);
        if (h.requests.some((r) => ['queued', 'counting', 'sending', 'received'].includes(r.state)))
          timer = setTimeout(() => void poll(), 1600);
      } catch {
        if (active) setError('Не удалось загрузить историю доработки.');
      }
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, artifact.revisionId, base, busy]);
  const old = history?.revisions.find((r) => r.id === selectedRevision);
  return (
    <details
      className="creative-details"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>Доработать с ИИ и посмотреть историю</summary>
      {open && (
        <>
          <p>
            Сохраните ручные правки перед запросом. Предложение можно сравнить, принять или
            отклонить. Каждый запрос расходует квоту.
          </p>
          {error && <p role="alert">{error}</p>}
          {artifact.contextStale && !artifact.contextReviewed && (
            <>
              <label>
                Результат ручной проверки связности
                <input
                  value={reviewReason}
                  maxLength={1000}
                  onChange={(e) => setReviewReason(e.target.value)}
                />
              </label>
              <button
                disabled={busy || disabled || !reviewReason.trim()}
                onClick={() =>
                  void run(async () => {
                    await textRequest(base + '/review-context', csrf, {
                      revisionId: artifact.revisionId,
                      reason: reviewReason,
                    });
                    await onChange();
                    setReviewReason('');
                  })
                }
              >
                Подтвердить ручную проверку изменений памяти
              </button>
              <p>Подтверждает утверждающий проекта после проверки и необходимых правок.</p>
            </>
          )}
          {artifact.workState && !['working', 'editing'].includes(artifact.workState) && (
            <button
              disabled={busy || disabled}
              onClick={() =>
                void run(async () => {
                  await textRequest(base + '/lifecycle', csrf, {
                    to: 'working',
                    expectedVersion: artifact.workVersion,
                    revisionId: artifact.revisionId,
                    hash: artifact.hash,
                    reason: 'Доработка утверждённой версии',
                  });
                  await onChange();
                })
              }
            >
              Создать новый рабочий черновик
            </button>
          )}
          <label>
            Уточнённая задача
            <textarea
              aria-label="Уточнённая задача"
              value={brief.topic}
              maxLength={20000}
              onChange={(e) => {
                setBrief({ ...brief, topic: e.target.value });
                setDirty(true);
              }}
            />
          </label>
          <label>
            Подача доработки
            <input
              value={brief.formatPreferences?.[artifact.format]?.style ?? brief.style}
              maxLength={2000}
              onChange={(e) => {
                setBrief({
                  ...brief,
                  style: e.target.value,
                  formatPreferences: {
                    ...brief.formatPreferences,
                    [artifact.format]: {
                      ...brief.formatPreferences?.[artifact.format],
                      style: e.target.value,
                    },
                  },
                });
                setDirty(true);
              }}
            />
          </label>
          <label>
            Что изменить
            <textarea
              aria-label="Что изменить"
              value={feedback}
              maxLength={4000}
              onChange={(e) => {
                setFeedback(e.target.value);
                setDirty(true);
              }}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={brief.useExperience !== false}
              onChange={(e) => {
                setBrief({ ...brief, useExperience: e.target.checked });
                setDirty(true);
              }}
            />
            Учитывать редакторский опыт при доработке
          </label>
          <label>
            Выберите фрагмент для доработки
            <textarea
              aria-label="Выберите фрагмент для доработки"
              readOnly
              value={artifact.text}
              rows={5}
              onSelect={(e) => {
                const a = e.currentTarget;
                setSelection(
                  a.selectionEnd > a.selectionStart
                    ? { start: a.selectionStart, end: a.selectionEnd }
                    : undefined,
                );
              }}
            />
          </label>
          <p>
            {selection
              ? `Выбран фрагмент: ${selection.start}–${selection.end}`
              : 'Доработка всего материала'}
          </p>
          <button type="button" onClick={() => setSelection(undefined)}>
            Доработать целиком
          </button>
          <button
            disabled={
              busy ||
              disabled ||
              !feedback.trim() ||
              (!!artifact.workState && !['working', 'editing'].includes(artifact.workState))
            }
            onClick={() =>
              void run(async () => {
                await refresh();
                const requirements = brief.formatRequirements?.[artifact.format];
                const next = {
                  ...brief,
                  formats: [artifact.format],
                  formatRequirements: requirements ? { [artifact.format]: requirements } : {},
                  formatPreferences: brief.formatPreferences?.[artifact.format]
                    ? { [artifact.format]: brief.formatPreferences[artifact.format] }
                    : {},
                };
                const body = { revisionId: artifact.revisionId, feedback, selection, input: next };
                const encoded = JSON.stringify(body);
                if (attempt.current?.body !== encoded)
                  attempt.current = { body: encoded, key: crypto.randomUUID() };
                await textRequest(base + '/refine', csrf, {
                  ...body,
                  requestKey: attempt.current!.key,
                });
                attempt.current = null;
                setFeedback('');
                setDirty(false);
              })
            }
          >
            Предложить доработку
          </button>
          <button
            disabled={busy}
            onClick={() => {
              setFeedback('');
              setBrief(artifact.brief ?? input);
              setDirty(false);
            }}
          >
            Отменить несохранённые замечания
          </button>
          {history?.requests
            .filter((r) => ['queued', 'counting', 'sending', 'received'].includes(r.state))
            .map((r) => (
              <p key={r.id}>
                Доработка готовится.{' '}
                <button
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
                  Проверить прерванную доработку
                </button>
              </p>
            ))}
          {history?.requests
            .filter((r) => ['failed', 'unknown'].includes(r.state))
            .map((r) => (
              <p role="status" key={r.id}>
                Доработка{' '}
                {r.state === 'unknown' ? 'с неизвестным исходом; резерв сохранён' : 'не выполнена'}:{' '}
                {workflowError(r.error_code)} Исходник сохранён; автоматического платного повтора
                нет.
              </p>
            ))}
          {history?.proposals.map((p) => (
            <details key={p.id}>
              <summary>
                Предложение: {p.feedback} ·{' '}
                {p.state === 'accepted'
                  ? 'Принято'
                  : p.state === 'rejected'
                    ? 'Отклонено'
                    : 'На рассмотрении'}
              </summary>
              <div className="creative-comparison">
                <div>
                  <h4>До</h4>
                  <pre>{p.before_text}</pre>
                </div>
                <div>
                  <h4>После</h4>
                  <pre>{p.after_text}</pre>
                </div>
              </div>
              {p.state === 'proposed' &&
                (['accepted', 'rejected'] as const).map((d) => (
                  <button
                    key={d}
                    disabled={busy || disabled}
                    onClick={() =>
                      void run(async () => {
                        await textRequest(base + '/decide', csrf, {
                          proposalId: p.id,
                          decision: d,
                        });
                        if (d === 'accepted') {
                          const request = history.requests.find((r) => r.id === p.id);
                          if (request) setBrief(request.input);
                          await onChange();
                        }
                      })
                    }
                  >
                    {d === 'accepted' ? 'Принять предложение' : 'Отклонить предложение'}
                  </button>
                ))}
            </details>
          ))}
          <label>
            Сохранённые версии
            <select
              aria-label="Сохранённые версии"
              value={selectedRevision}
              onChange={(e) => setSelectedRevision(e.target.value)}
            >
              <option value="">Выберите версию для сравнения</option>
              {history?.revisions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.created_at} · {r.id.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>
          {old && (
            <>
              <div className="creative-comparison">
                <div>
                  <h4>Выбранная версия</h4>
                  <pre>{old.text}</pre>
                </div>
                <div>
                  <h4>Текущая версия</h4>
                  <pre>{artifact.text}</pre>
                </div>
              </div>
              <button
                disabled={busy || disabled || old.id === artifact.revisionId}
                onClick={() =>
                  void run(async () => {
                    await textRequest(base + '/restore', csrf, {
                      expectedRevision: artifact.revisionId,
                      revisionId: old.id,
                    });
                    await onChange();
                  })
                }
              >
                Восстановить как новую версию
              </button>
            </>
          )}
          {artifact.workState && ['working', 'editing'].includes(artifact.workState) && (
            <button
              disabled={busy || disabled}
              onClick={() =>
                void run(async () => {
                  await textRequest(base + '/lifecycle', csrf, {
                    to: artifact.workState === 'working' ? 'editing' : 'approved',
                    expectedVersion: artifact.workVersion,
                    revisionId: artifact.revisionId,
                    hash: artifact.hash,
                    reason: 'Редакторская проверка материала',
                  });
                  await onChange();
                })
              }
            >
              {artifact.workState === 'working'
                ? 'Передать на редактуру'
                : 'Утвердить текущую версию'}
            </button>
          )}
        </>
      )}
    </details>
  );
}
