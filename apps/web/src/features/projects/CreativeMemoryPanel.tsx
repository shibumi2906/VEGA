import { useEffect, useState } from 'react';
import {
  creativeFormats,
  memoryConflicts,
  type CreativeInput,
  type MemoryEntry,
  type MemoryPayload,
} from '@vega/domain/creative';
import { textRequest } from '../collaboration/TextWorkspace';
import type { EditableArtifact } from './CreativeRevisionPanel';
import { workflowError } from './creative-errors';

export function CreativeMemoryPanel({
  projectId,
  csrf,
  requestId,
  input,
  artifact,
  disabled,
  onDirtyChange,
}: {
  projectId: string;
  csrf: string;
  requestId: string;
  input: CreativeInput;
  artifact: EditableArtifact;
  disabled: boolean;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const base = `/v1/projects/${projectId}/creative`;
  const [open, setOpen] = useState(false),
    [entries, setEntries] = useState<MemoryEntry[]>([]);
  const [edit, setEdit] = useState<MemoryEntry | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [shared, setShared] = useState<(MemoryEntry & { project_id: string })[]>([]);
  const [history, setHistory] = useState<
    { version: number; status: MemoryEntry['status']; payload: MemoryPayload }[]
  >([]);
  useEffect(() => {
    onDirtyChange(!!edit || busy);
    return () => onDirtyChange(false);
  }, [edit, busy, onDirtyChange]);
  async function refresh() {
    const r = await textRequest(base + '/memory', csrf);
    setEntries(r.entries);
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
  const update = (changes: Partial<MemoryPayload>) =>
    setEdit(edit ? { ...edit, payload: { ...edit.payload, ...changes } } : null);
  const statuses = {
    proposed: 'Предложено',
    active: 'Подтверждено',
    rejected: 'Отклонено',
    disabled: 'Отключено',
  };
  useEffect(() => {
    if (open) void refresh().catch(() => setError('Не удалось обновить память.'));
  }, [artifact.revisionId]);
  return (
    <details
      className="creative-details"
      open={open}
      onToggle={(e) => {
        setOpen(e.currentTarget.open);
        if (e.currentTarget.open) void run(async () => {});
      }}
    >
      <summary>Память сериала и редакторский опыт</summary>
      {open && (
        <>
          <p>
            Только подтверждённые записи используются дальше. Для фактов нужна утверждённая версия
            серии. Проверка ниже сравнивает структурированные утверждения; смысл текста проверяет
            редактор.
          </p>
          {error && <p role="alert">{error}</p>}
          {input.serial && (
            <button
              disabled={busy || disabled}
              onClick={() =>
                void run(async () => {
                  await textRequest(
                    `${base}/${requestId}/artifacts/${artifact.workId}/memory-suggestions`,
                    csrf,
                    {},
                  );
                })
              }
            >
              Извлечь заготовки памяти из утверждённой серии
            </button>
          )}
          <button
            disabled={busy || disabled || !artifact.sourceNodeId}
            onClick={() =>
              setEdit({
                id: '',
                version: 0,
                status: 'proposed',
                payload: {
                  kind: 'lesson',
                  subject: 'Редакторская подача',
                  predicate: 'Предпочтение',
                  value: '',
                  reason: '',
                  time: input.serial?.storyTime ?? 0,
                  mode: 'fact',
                  format: artifact.format,
                  ...(input.serial ? { series: input.serial } : {}),
                  source: {
                    workId: artifact.workId,
                    revisionId: artifact.revisionId,
                    nodeId: artifact.sourceNodeId!,
                    quote: artifact.text.slice(0, 800),
                  },
                },
              })
            }
          >
            Предложить правило по этой версии
          </button>
          <button
            disabled={busy || disabled}
            onClick={() =>
              void run(async () => setShared(await textRequest(base + '/memory/shared', csrf)))
            }
          >
            Открыть библиотеку правил компании
          </button>
          {shared.map((e) => (
            <p key={e.id}>
              {e.payload.value}
              <button
                disabled={busy || disabled}
                onClick={() =>
                  void run(async () => {
                    await textRequest(base + '/memory/import', csrf, {
                      sourceProjectId: e.project_id,
                      memoryId: e.id,
                    });
                  })
                }
              >
                Перенести как предложение в этот проект
              </button>
            </p>
          ))}
          {entries.map((e) => (
            <div className="creative-memory-entry" key={e.id}>
              <strong>
                {e.payload.subject}: {e.payload.value}
              </strong>
              <p>
                {statuses[e.status]} · v{e.version}
                {e.stale ? ' · источник устарел' : ''} ·{' '}
                {e.payload.kind === 'lesson' ? 'Редакторский опыт' : 'Память истории'}
              </p>
              <small>
                Источник: {e.payload.source.workId.slice(0, 8)} /{' '}
                {e.payload.source.revisionId.slice(0, 8)} · {e.payload.source.quote}
              </small>
              <button
                disabled={busy || disabled}
                onClick={() => {
                  setEdit(structuredClone(e));
                  setHistory([]);
                  setOverrideReason('');
                }}
              >
                Проверить / изменить
              </button>
            </div>
          ))}
          {edit && (
            <fieldset>
              <legend>Проверка записи памяти</legend>
              {edit.id && (
                <>
                  <button
                    disabled={busy}
                    onClick={() =>
                      void run(async () =>
                        setHistory(
                          await textRequest(base + '/memory/' + edit.id + '/history', csrf),
                        ),
                      )
                    }
                  >
                    История правила
                  </button>
                  {history.map((h) => (
                    <details key={h.version}>
                      <summary>
                        Версия {h.version} · {statuses[h.status]}
                      </summary>
                      <p>{h.payload.value}</p>
                      <p>{h.payload.reason}</p>
                      <button
                        disabled={busy}
                        onClick={() =>
                          setEdit({
                            ...edit,
                            payload: structuredClone(h.payload),
                            status: 'proposed',
                          })
                        }
                      >
                        Взять за основу новой версии
                      </button>
                    </details>
                  ))}
                </>
              )}
              <label>
                Тип
                <select
                  value={edit.payload.kind}
                  onChange={(e) => update({ kind: e.target.value as MemoryPayload['kind'] })}
                >
                  {[
                    ['lesson', 'Редакторское правило'],
                    ['state', 'Состояние / предмет'],
                    ['knowledge', 'Знание персонажа'],
                    ['thread', 'Сюжетная линия'],
                    ['event', 'Событие'],
                  ].map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              {edit.payload.kind === 'lesson' && (
                <>
                  <label>
                    Область правила
                    <select
                      value={edit.payload.scope ?? 'project'}
                      onChange={(e) => update({ scope: e.target.value as 'project' | 'company' })}
                    >
                      <option value="project">Проект</option>
                      <option value="company">Библиотека компании (публикует администратор)</option>
                    </select>
                  </label>
                  <label>
                    Применять к формату
                    <select
                      value={edit.payload.format ?? ''}
                      onChange={(e) => {
                        const { format: _format, ...rest } = edit.payload;
                        void _format;
                        setEdit({
                          ...edit,
                          payload: e.target.value
                            ? {
                                ...rest,
                                format: e.target.value as MemoryPayload['format'] & string,
                              }
                            : rest,
                        });
                      }}
                    >
                      <option value="">Все форматы</option>
                      {creativeFormats.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  {edit.payload.series && (
                    <button
                      onClick={() => {
                        const { series: _series, ...rest } = edit.payload;
                        void _series;
                        setEdit({ ...edit, payload: rest });
                      }}
                    >
                      Применять ко всему проекту, а не только этому сериалу
                    </button>
                  )}
                </>
              )}
              <label>
                Персонаж / предмет / тема
                <input
                  value={edit.payload.subject}
                  maxLength={200}
                  onChange={(e) => update({ subject: e.target.value })}
                />
              </label>
              <label>
                Свойство / правило
                <input
                  value={edit.payload.predicate}
                  maxLength={200}
                  onChange={(e) => update({ predicate: e.target.value })}
                />
              </label>
              <label>
                Значение или текст правила
                <textarea
                  aria-label="Значение или текст правила"
                  value={edit.payload.value}
                  maxLength={3000}
                  onChange={(e) => update({ value: e.target.value })}
                />
              </label>
              <label>
                Почему это важно
                <textarea
                  aria-label="Почему это важно"
                  value={edit.payload.reason}
                  maxLength={2000}
                  onChange={(e) => update({ reason: e.target.value })}
                />
              </label>
              <label>
                Время события
                <input
                  type="number"
                  value={edit.payload.time}
                  onChange={(e) => update({ time: Number(e.target.value) })}
                />
              </label>
              <label>
                Достоверность
                <select
                  value={edit.payload.mode}
                  onChange={(e) => update({ mode: e.target.value as 'fact' | 'belief' })}
                >
                  <option value="fact">Факт</option>
                  <option value="belief">Мнение / ложь / предположение</option>
                </select>
              </label>
              <label>
                Цитата источника
                <textarea
                  aria-label="Цитата источника"
                  value={edit.payload.source.quote}
                  maxLength={4000}
                  onChange={(e) =>
                    update({ source: { ...edit.payload.source, quote: e.target.value } })
                  }
                />
              </label>
              <label>
                Пример до правки (для урока)
                <textarea
                  aria-label="Пример до правки (для урока)"
                  value={edit.payload.before ?? ''}
                  maxLength={4000}
                  onChange={(e) => update({ before: e.target.value })}
                />
              </label>
              {!!memoryConflicts(
                entries.filter((e) => e.id !== edit.id),
                edit.payload,
              ).length && (
                <p role="alert">
                  Есть противоречащие записи для того же времени. Подтверждение требует явного
                  решения о замене.
                </p>
              )}
              <label>
                Причина замены противоречащих фактов
                <input
                  maxLength={2000}
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                />
              </label>
              {(['proposed', 'active', 'rejected', 'disabled'] as const).map((status) => (
                <button
                  key={status}
                  disabled={
                    busy || disabled || !edit.payload.value.trim() || !edit.payload.reason.trim()
                  }
                  onClick={() =>
                    void run(async () => {
                      await textRequest(base + '/memory', csrf, {
                        ...(edit.id ? { id: edit.id, expectedVersion: edit.version } : {}),
                        status,
                        payload: edit.payload,
                        ...(overrideReason.trim() ? { overrideReason } : {}),
                      });
                      setEdit(null);
                    })
                  }
                >
                  {status === 'proposed'
                    ? 'Сохранить предложение'
                    : status === 'active'
                      ? 'Подтвердить'
                      : status === 'rejected'
                        ? 'Отклонить'
                        : 'Отключить'}
                </button>
              ))}
              <button onClick={() => setEdit(null)}>Закрыть запись</button>
            </fieldset>
          )}
        </>
      )}
    </details>
  );
}
