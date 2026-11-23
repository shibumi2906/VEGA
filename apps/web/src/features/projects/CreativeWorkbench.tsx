import { useEffect, useRef, useState } from 'react';
import {
  creativeDefaults,
  creativeFormats,
  type CreativeFormat,
  type CreativeInput,
} from '@vega/domain/creative';
import { shortFormLocales } from '@vega/domain/short-form';
import { textRequest } from '../collaboration/TextWorkspace';
import { CreativeBriefDialog } from './CreativeBriefDialog';
import { CreativeSourceUpload } from './CreativeSourceUpload';
import { SerialTaskFields } from './SerialTaskFields';
import { CreativeRevisionPanel, type EditableArtifact } from './CreativeRevisionPanel';
import { CreativeMemoryPanel } from './CreativeMemoryPanel';
import { ComicIllustrations } from '../comics/pages/ComicIllustrations';

interface ResultArtifact extends EditableArtifact {
  workId: string;
  format: CreativeFormat;
  title: string;
  revisionId: string;
  text: string;
}
interface Result {
  id: string;
  state: string;
  input: CreativeInput;
  errorCode: string | null;
  inputTokens: number;
  outputTokens: number;
  updatedAt?: string;
  artifacts: ResultArtifact[];
  contextStale?: boolean;
  context?: {
    hash: string;
    entries: { id: string; version: number; payload: { subject: string; value: string } }[];
  };
}
interface Info {
  enabled: boolean;
  configured: boolean;
  model: string;
  dailyLimitEnabled?: boolean;
  quota: { limit: number; used: number; reserved: number; remaining: number; reset: string };
  items: {
    id: string;
    topic: string;
    state: string;
    formats: CreativeFormat[];
    created_at: string;
    error_code: string | null;
  }[];
}
const errors: Record<string, string> = {
  SERIAL_PREVIOUS_EPISODE_REQUIRED: 'Сначала создайте предыдущую серию этого сезона и ветки.',
  SERIAL_PREVIOUS_SEASON_REQUIRED: 'Сначала создайте предыдущий сезон этой ветки.',
  SERIAL_PREVIOUS_EPISODE_MEMORY_REQUIRED:
    'Утвердите предыдущие серии и подтвердите их память перед продолжением.',
  SERIAL_EPISODE_EXISTS: 'Эта серия уже создана. Откройте её в истории для доработки.',
  SERIAL_CONTEXT_REQUIRES_REVIEW:
    'Память истории слишком велика для запроса. Пересмотрите записи перед продолжением.',
  SESSION_REQUIRED:
    'Сессия входа отсутствует. Обновите страницу и войдите снова; сохранённые работы останутся в проекте.',
  SESSION_EXPIRED:
    'Сессия истекла. Обновите страницу и войдите снова; сохранённые работы останутся в проекте.',
  CSRF_INVALID:
    'Страница использует устаревшие данные входа. Обновите её перед запуском; сохранённые работы останутся в проекте.',
  CREATIVE_EXTERNAL_RESULT_UNKNOWN:
    'Задание было прервано после отправки провайдеру. Резерв токенов сохранён; платный запрос не повторялся.',
  ACCESS_DENIED:
    'Для этого действия нужны права на создание материалов и AI в проекте. Они назначаются администратором в настройках проекта.',
  OPENAI_KEY_REJECTED:
    'Провайдер отклонил доступ. Сохранённый результат и ваши материалы остаются в проекте.',
  OPENAI_ACCESS_DENIED: 'У проекта OpenAI нет доступа к выбранной модели.',
  OPENAI_MODEL_UNAVAILABLE: 'Выбранная модель недоступна в API этого проекта.',
  OPENAI_QUOTA_OR_RATE_LIMIT:
    'OpenAI ограничил запрос: проверьте доступный баланс или повторите позднее.',
  OPENAI_CREDIT_BALANCE_EXHAUSTED:
    'Закончились кредиты OpenAI API. Пополните баланс в Billing и повторите запуск.',
  OPENAI_BILLING_OR_USAGE_LIMIT:
    'OpenAI не принял запрос из-за состояния оплаты или квоты API. Проверьте Billing и Limits в аккаунте, которому принадлежит ключ.',
  OPENAI_SPEND_LIMIT:
    'Достигнут лимит расходов OpenAI API. Проверьте Limits проекта и организации.',
  OPENAI_RATE_LIMIT:
    'OpenAI временно ограничил частоту запросов. Подождите немного и повторите запуск.',
  OPENAI_CONNECTION_FAILED:
    'Ответ провайдера не получен. Автоматический платный повтор не выполнялся.',
  OPENAI_REQUEST_TIMEOUT:
    'За 10 минут провайдер не вернул ответ. Результат и расход неизвестны; резерв сохранён. Платный запрос автоматически не повторяется.',
  CREATIVE_DAILY_LIMIT:
    'Достигнут суточный предел или недостаточно свободных токенов для этого запроса. Квота обновляется в 00:00 UTC.',
  CREATIVE_OUTPUT_INCOMPLETE:
    'Ответ не поместился в предел генерации. Уменьшите число форматов в следующем запросе.',
  CREATIVE_OUTPUT_INVALID:
    'Полученный ответ не прошёл проверку структуры. Автоматический платный повтор не выполнялся.',
  CREATIVE_COLLAB_EDITOR_REQUIRED:
    'Материал уже открыт в совместном редакторе. Продолжите правку в разделе «Тексты и версии».',
  CREATIVE_REVISION_CONFLICT:
    'Материал изменён в другой вкладке. Обновите результат перед сохранением.',
  NEW_DRAFT_REQUIRED:
    'Эта версия уже утверждена. Создайте рабочий черновик в разделе «Тексты и версии».',
  OPENAI_API_KEY_REQUIRED: 'Генерация пока недоступна: подключение провайдера не настроено.',
  CREATIVE_PROVIDER_DISABLED: 'Генерация недоступна в этой среде.',
};
function errorMessage(error: unknown) {
  return (
    Object.entries(errors).find(([code]) => String(error).includes(code))?.[1] ??
    (String(error).startsWith('401:')
      ? 'Сессия входа больше не действует. Обновите страницу и войдите снова.'
      : String(error).startsWith('403:')
        ? 'Сервер отклонил запрос по данным входа или правам доступа. Обновите страницу; если ошибка повторится, проверьте права проекта.'
        : String(error).startsWith('400:') || String(error).startsWith('422:')
          ? 'Сервер не принял параметры задания. Обновите страницу до текущей версии и проверьте заполненные поля.'
          : 'Не удалось получить ответ сервера. Сохранённые работы остаются в проекте. Обновите страницу и проверьте историю перед повторной генерацией.')
  );
}
const states: Record<string, string> = {
  queued: 'В очереди',
  counting: 'Подготовка',
  sending: 'Создаётся',
  received: 'Подготовлен ответ',
  completed: 'Готово',
  failed: 'Не выполнено',
  unknown: 'Нужна проверка',
};
const localeName = new Intl.DisplayNames(['ru'], { type: 'language' });
function RichText({ text }: { text: string }) {
  const inline = (value: string) =>
    value
      .split(/(\*\*[^*]+\*\*)/g)
      .map((part, i) =>
        part.startsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : part,
      );
  return (
    <div className="creative-prose">
      {text.split(/\n\n+/).map((p, i) => {
        if (p.startsWith('# ')) return <h2 key={i}>{inline(p.slice(2))}</h2>;
        if (p.startsWith('## ')) return <h3 key={i}>{inline(p.slice(3))}</h3>;
        if (p.startsWith('### ')) return <h4 key={i}>{inline(p.slice(4))}</h4>;
        if (p.includes('|') && p.includes('\n')) return <pre key={i}>{p}</pre>;
        return <p key={i}>{inline(p)}</p>;
      })}
    </div>
  );
}
export function CreativeWorkbench({
  projectId,
  csrf,
  onStudio,
  onNewTask,
  onDirtyChange,
}: {
  projectId: string;
  csrf: string;
  onStudio: (studio: string) => void;
  onNewTask: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const base = `/v1/projects/${projectId}/creative`;
  const sourceFileInput = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState<CreativeInput>({
    ...creativeDefaults,
    topic: '',
    formats: ['short_video'],
  });
  const [info, setInfo] = useState<Info | null>(null);
  const [selectedId, setSelectedId] = useState(
    () => new URLSearchParams(location.search).get('request') ?? '',
  );
  const [result, setResult] = useState<Result | null>(null);
  const [artifactId, setArtifactId] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState(false);
  const [refinementDirty, setRefinementDirty] = useState(false);
  const [memoryDirty, setMemoryDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [clarifying, setClarifying] = useState(false);
  const [extractingSource, setExtractingSource] = useState(false);
  const [pendingSource, setPendingSource] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [epoch, setEpoch] = useState(0);
  const attempt = useRef<{ body: string; key: string } | null>(null);
  const refresh = async () => {
    const next: Info = await textRequest(base, csrf);
    setInfo(next);
    if (new URLSearchParams(location.search).get('draft') !== 'new')
      setSelectedId((current) => current || next.items[0]?.id || '');
  };
  useEffect(() => {
    const url = new URL(location.href);
    if (selectedId) {
      url.searchParams.set('request', selectedId);
      url.searchParams.delete('draft');
    } else url.searchParams.delete('request');
    history.replaceState(null, '', url);
  }, [selectedId]);
  useEffect(() => {
    void refresh().catch(() =>
      setError('Не удалось загрузить рабочее пространство. Обновите страницу.'),
    );
  }, [projectId]);
  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next: Result = await textRequest(base + '/' + selectedId, csrf);
        if (!active) return;
        setResult(next);
        setArtifactId((current) =>
          next.artifacts.some((a) => a.workId === current)
            ? current
            : (next.artifacts[0]?.workId ?? ''),
        );
        if (['queued', 'counting', 'sending', 'received'].includes(next.state))
          timer = setTimeout(() => void poll(), 1600);
        else {
          void refresh();
          if (next.errorCode) setError(errorMessage(next.errorCode));
        }
      } catch (e) {
        if (active) {
          setError(errorMessage(e));
          timer = setTimeout(() => void poll(), 5000);
        }
      }
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [selectedId, epoch, projectId]);
  const generating =
    !!selectedId &&
    (!result || ['queued', 'counting', 'sending', 'received'].includes(result.state));
  const artifact = result?.artifacts.find((a) => a.workId === artifactId);
  const manualDirty = Object.keys(drafts).length > 0;
  const dirty = manualDirty || refinementDirty || memoryDirty;
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (dirty) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    addEventListener('beforeunload', guard);
    return () => removeEventListener('beforeunload', guard);
  }, [dirty]);
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (new URLSearchParams(location.search).get('draft') === 'new')
      document.getElementById('creative-topic')?.focus();
  }, []);
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await work();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function create(brief: CreativeInput) {
    await run(async () => {
      const body = JSON.stringify(brief);
      if (attempt.current?.body !== body) attempt.current = { body, key: crypto.randomUUID() };
      const created = await textRequest(base, csrf, {
        input: brief,
        requestKey: attempt.current!.key,
      });
      attempt.current = null;
      setResult(null);
      setDrafts({});
      setEditing(false);
      setSelectedId(created.id);
      setEpoch((n) => n + 1);
      await refresh();
    });
  }
  function download(filename: string, text: string) {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <div className="creative-workbench">
      {clarifying && (
        <CreativeBriefDialog
          input={input}
          onClose={() => setClarifying(false)}
          onConfirm={(brief) => {
            setInput(brief);
            setClarifying(false);
            void create(brief);
          }}
        />
      )}
      <div className="creative-heading">
        <div>
          <span className="vega-eyebrow">От идеи к произведению</span>
          <h1>Что создадим сегодня?</h1>
          <p>Начните с темы или исходного материала. Выберите, во что его превратить.</p>
        </div>
        <button type="button" onClick={onNewTask}>
          + Новая задача
        </button>
      </div>
      <div className="creative-columns">
        <div className="creative-main">
          <form
            className="creative-composer"
            onSubmit={(e) => {
              e.preventDefault();
              if (extractingSource || pendingSource || busy || generating || dirty) return;
              setClarifying(true);
            }}
          >
            <div className="creative-step">
              <span>01</span>
              <h2>Ваша идея</h2>
              <small>Одной темы достаточно</small>
            </div>
            <label className="sr-only" htmlFor="creative-topic">
              Тема или задача
            </label>
            <textarea
              id="creative-topic"
              className="creative-topic"
              value={input.topic}
              onChange={(e) => setInput({ ...input, topic: e.target.value })}
              maxLength={20000}
              rows={4}
              required
              placeholder="О чём рассказать? Опишите тему, сюжет или результат, который хотите получить…"
            />
            <CreativeSourceUpload
              fileInputRef={sourceFileInput}
              projectId={projectId}
              csrf={csrf}
              sourceText={input.sourceText}
              onApply={(sourceText) => setInput({ ...input, sourceText })}
              onBusyChange={setExtractingSource}
              onPreviewChange={setPendingSource}
            />
            <SerialTaskFields
              onAttachSource={() => sourceFileInput.current?.click()}
              sourceBusy={extractingSource}
              key={projectId}
              projectId={projectId}
              csrf={csrf}
              input={input}
              onChange={setInput}
            />
            <div className="creative-step">
              <span>02</span>
              <h2>Выберите результат</h2>
              <small>До 6 форматов за один запрос</small>
            </div>
            <div className="creative-format-grid">
              {creativeFormats.map((f, i) => (
                <label
                  key={f.id}
                  className={
                    'creative-format ' + (input.formats.includes(f.id) ? 'is-selected' : '')
                  }
                >
                  <input
                    type="checkbox"
                    checked={input.formats.includes(f.id)}
                    disabled={!input.formats.includes(f.id) && input.formats.length >= 6}
                    onChange={(e) =>
                      setInput({
                        ...input,
                        formats: e.target.checked
                          ? [...input.formats, f.id]
                          : input.formats.filter((id) => id !== f.id),
                      })
                    }
                  />
                  <span className="creative-format-symbol" aria-hidden="true">
                    {['↗', '≡', '▣', '▤', '▦', '▧', '◇', '⑂', '◈', '≋', '▶', '⬡'][i]}
                  </span>
                  <strong>{f.title}</strong>
                  <small>{f.description}</small>
                  <span className="creative-check" aria-hidden="true">
                    {input.formats.includes(f.id) ? '✓' : '+'}
                  </span>
                </label>
              ))}
            </div>
            <div className="creative-step">
              <span>03</span>
              <h2>Подача</h2>
              <small>Настройте под свою задачу</small>
            </div>
            <div className="creative-preferences">
              <label>
                Язык
                <select
                  value={input.locale}
                  onChange={(e) => setInput({ ...input, locale: e.target.value })}
                >
                  {shortFormLocales.map((l) => (
                    <option key={l} value={l}>
                      {localeName.of(l)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Стиль
                <input
                  value={input.style}
                  maxLength={2000}
                  onChange={(e) => setInput({ ...input, style: e.target.value })}
                  required
                />
              </label>
            </div>
            <details className="creative-details">
              <summary>Аудитория, цель и исходные материалы</summary>
              <div className="creative-preferences">
                <label>
                  Для кого
                  <input
                    value={input.audience}
                    maxLength={2000}
                    onChange={(e) => setInput({ ...input, audience: e.target.value })}
                    required
                  />
                </label>
                <label>
                  Цель
                  <input
                    value={input.goal}
                    maxLength={2000}
                    onChange={(e) => setInput({ ...input, goal: e.target.value })}
                    required
                  />
                </label>
              </div>
              <label>
                Исходный текст или ваши заметки
                <textarea
                  rows={5}
                  value={input.sourceText}
                  maxLength={50000}
                  onChange={(e) => setInput({ ...input, sourceText: e.target.value })}
                  placeholder="Необязательно. Добавьте факты, фрагмент текста, описание мира или персонажей."
                />
              </label>
            </details>
            <div className="creative-submit">
              <div>
                <strong>
                  {input.formats.length}{' '}
                  {input.formats.length === 1
                    ? 'формат выбран'
                    : input.formats.length < 5
                      ? 'формата выбрано'
                      : 'форматов выбрано'}
                </strong>
                <small>Результат сохранится в этом проекте</small>
              </div>
              <button
                className="vega-primary"
                type="submit"
                disabled={
                  busy ||
                  extractingSource ||
                  pendingSource ||
                  generating ||
                  !input.topic.trim() ||
                  !input.formats.length ||
                  dirty
                }
              >
                {generating ? 'Создаём материалы…' : busy ? 'Подготовка…' : 'Уточнить и создать'}
                <span aria-hidden="true">↗</span>
              </button>
            </div>
          </form>
          {pendingSource && (
            <p role="status">
              Проверьте текст из файла и нажмите «Добавить текст к заданию» или «Не добавлять».
            </p>
          )}
          {error && (
            <div className="vega-notice vega-notice-error" role="alert">
              {error}
            </div>
          )}
          {message && (
            <div className="vega-notice" role="status">
              {message}
            </div>
          )}
          {selectedId && (
            <section className="creative-results" aria-label="Результаты генерации">
              <div className="creative-results-header">
                <div>
                  <span className="vega-eyebrow">Ваши материалы</span>
                  <h2>
                    {generating
                      ? result?.state === 'received'
                        ? 'Сохраняем ваши материалы'
                        : 'Идея обретает форму'
                      : result?.state === 'completed'
                        ? 'Готово к работе'
                        : states[result?.state ?? 'queued']}
                  </h2>
                </div>
                {generating && (
                  <span className="creative-spinner" aria-label="Генерация выполняется" />
                )}
              </div>
              {generating && (
                <p className="creative-progress">
                  Генерация нескольких форматов может занять несколько минут. Можно оставить эту
                  страницу открытой — результаты появятся здесь.
                </p>
              )}
              {result?.state === 'unknown' && (
                <p>
                  Исход запроса неизвестен. Резерв токенов сохранён; повторная генерация
                  автоматически не запускается.
                </p>
              )}
              {result?.state === 'received' && (
                <button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await textRequest(base + '/' + selectedId + '/resume', csrf, {});
                      setEpoch((n) => n + 1);
                    })
                  }
                >
                  Сохранить полученный ответ
                </button>
              )}
              {!!result?.artifacts.length && (
                <>
                  <div className="creative-result-tabs" role="group" aria-label="Созданные форматы">
                    {result.artifacts.map((a) => (
                      <button
                        key={a.workId}
                        aria-pressed={artifactId === a.workId}
                        disabled={dirty && artifactId !== a.workId}
                        onClick={() => {
                          setArtifactId(a.workId);
                          setEditing(false);
                        }}
                      >
                        {creativeFormats.find((f) => f.id === a.format)?.title}
                      </button>
                    ))}
                  </div>
                  {artifact && (
                    <>
                      {artifact.format === 'comic' && <h3>1. Сценарий комикса</h3>}
                      {result.contextStale && (
                        <p role="alert">
                          Память, использованная при создании, изменилась. Проверьте связанные серии
                          и материалы перед новым утверждением и выпуском.
                        </p>
                      )}
                      <div className="creative-document-tools">
                        <span className="vega-draft-badge">
                          {artifact.workState === 'approved'
                            ? 'Утверждено'
                            : artifact.workState === 'editing'
                              ? 'На редактуре'
                              : artifact.workState === 'released'
                                ? 'Выпущено'
                                : 'Черновик'}{' '}
                          · {result.input.locale}
                        </span>
                        <div>
                          <button onClick={() => setEditing(!editing)}>
                            {editing ? 'Просмотр' : 'Редактировать'}
                          </button>
                          <button
                            disabled={busy || dirty}
                            onClick={() =>
                              void run(async () => {
                                const file = await textRequest(
                                  `${base}/${selectedId}/artifacts/${artifact.workId}/export`,
                                  csrf,
                                );
                                download(file.filename, file.text);
                              })
                            }
                          >
                            Скачать .md
                          </button>
                          <button disabled={dirty} onClick={() => onStudio('text')}>
                            Версии и согласование ↗
                          </button>
                        </div>
                      </div>
                      {editing ? (
                        <textarea
                          className="creative-document-editor"
                          aria-label="Текст материала"
                          value={drafts[artifact.workId] ?? artifact.text}
                          onChange={(e) =>
                            setDrafts({ ...drafts, [artifact.workId]: e.target.value })
                          }
                          maxLength={300000}
                          rows={20}
                          dir="auto"
                        />
                      ) : (
                        <div className="creative-document" dir="auto">
                          <RichText text={drafts[artifact.workId] ?? artifact.text} />
                        </div>
                      )}
                      {drafts[artifact.workId] !== undefined && (
                        <div className="creative-save-row">
                          <span>Есть несохранённые изменения</span>
                          <button
                            disabled={busy}
                            onClick={() => {
                              setDrafts((d) => {
                                const n = { ...d };
                                delete n[artifact.workId];
                                return n;
                              });
                            }}
                          >
                            Отменить правки
                          </button>
                          <button
                            className="vega-primary"
                            disabled={busy}
                            onClick={() =>
                              void run(async () => {
                                await textRequest(
                                  `${base}/${selectedId}/artifacts/${artifact.workId}`,
                                  csrf,
                                  {
                                    expectedRevision: artifact.revisionId,
                                    text: drafts[artifact.workId],
                                  },
                                );
                                setResult(await textRequest(base + '/' + selectedId, csrf));
                                setDrafts((d) => {
                                  const n = { ...d };
                                  delete n[artifact.workId];
                                  return n;
                                });
                                setMessage('Новая версия сохранена.');
                              })
                            }
                          >
                            Сохранить версию
                          </button>
                        </div>
                      )}
                      {artifact.format === 'comic' && (
                        <ComicIllustrations
                          key={artifact.revisionId}
                          projectId={projectId}
                          workId={artifact.workId}
                          revisionId={artifact.revisionId}
                          csrf={csrf}
                          disabled={dirty}
                        />
                      )}
                      <p className="creative-footnote">
                        Автоматический поиск источников не запускался. Проверьте отмеченные
                        утверждения перед выпуском.
                      </p>
                      <CreativeRevisionPanel
                        key={artifact.workId}
                        projectId={projectId}
                        requestId={selectedId}
                        csrf={csrf}
                        input={result.input}
                        artifact={artifact}
                        disabled={manualDirty || memoryDirty || busy || generating}
                        onDirtyChange={setRefinementDirty}
                        onChange={async () => {
                          setResult(await textRequest(base + '/' + selectedId, csrf));
                        }}
                      />
                      {artifact.sourceNodeId && (
                        <CreativeMemoryPanel
                          key={artifact.workId + 'memory'}
                          projectId={projectId}
                          requestId={selectedId}
                          csrf={csrf}
                          input={result.input}
                          artifact={artifact}
                          disabled={manualDirty || refinementDirty || busy || generating}
                          onDirtyChange={setMemoryDirty}
                        />
                      )}
                      {!!(artifact.context ?? result.context)?.entries.length && (
                        <details>
                          <summary>Правила и память, использованные при создании</summary>
                          <ul>
                            {(artifact.context ?? result.context)!.entries.map((e) => (
                              <li key={e.id}>
                                {e.payload.subject}: {e.payload.value} · v{e.version}
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </>
                  )}
                </>
              )}
            </section>
          )}
          {generating &&
            result?.updatedAt &&
            Date.now() - Date.parse(result.updatedAt) > 180000 && (
              <button
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await textRequest(base + '/' + selectedId + '/resume', csrf, {});
                    setEpoch((n) => n + 1);
                  })
                }
              >
                Проверить прерванное задание
              </button>
            )}
        </div>
        <aside className="creative-aside">
          <section className="creative-guide">
            <span className="creative-guide-art" aria-hidden="true">
              ✦
            </span>
            <span className="vega-eyebrow">Один замысел. Много форм.</span>
            <h2>
              Связанные материалы
              <br />в одном проекте
            </h2>
            <p>Создавайте текстовую основу, развивайте её в студиях и собирайте выпуск.</p>
            <ol>
              <li>
                <b>Создайте</b>
                <span>Тема, формат и подача</span>
              </li>
              <li>
                <b>Доработайте</b>
                <span>Редакторы, версии и языки</span>
              </li>
              <li>
                <b>Подготовьте выпуск</b>
                <span>Проверка и экспорт</span>
              </li>
            </ol>
            <p className="creative-footnote">
              Для изображений, звука и видео здесь создаются задания и планы. Сами медиафайлы
              готовятся в соответствующих студиях.
            </p>
          </section>
          <section className="creative-history">
            <div className="creative-small-heading">
              <h2>Последние работы</h2>
              <button aria-label="Обновить последние работы" onClick={() => void refresh()}>
                ↻
              </button>
            </div>
            {!info?.items.length ? (
              <p className="creative-empty">
                Здесь появятся ваши материалы. Начните с первой идеи.
              </p>
            ) : (
              <ul>
                {info.items.map((item) => (
                  <li key={item.id}>
                    <button
                      disabled={dirty}
                      aria-current={item.id === selectedId ? 'true' : undefined}
                      onClick={() => {
                        setResult(null);
                        setDrafts({});
                        setSelectedId(item.id);
                        setEditing(false);
                      }}
                    >
                      <strong>{item.topic}</strong>
                      <small>
                        {item.formats
                          .map((id) => creativeFormats.find((f) => f.id === id)?.title)
                          .join(' · ')}
                      </small>
                      <span className={'creative-history-state state-' + item.state}>
                        {states[item.state] ?? item.state}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {info && info.dailyLimitEnabled !== false && (
            <div className="creative-quota">
              <span>GPT‑6.1 Sol</span>
              <strong>
                {info.quota.remaining.toLocaleString('ru-RU')} <small>токенов доступно</small>
              </strong>
              <div className="creative-quota-track">
                <span
                  style={{
                    width:
                      Math.min(
                        100,
                        (100 * (info.quota.used + info.quota.reserved)) / info.quota.limit,
                      ) + '%',
                  }}
                />
              </div>
              <small>
                Предел {info.quota.limit.toLocaleString('ru-RU')} в сутки · {info.quota.reset}
              </small>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
