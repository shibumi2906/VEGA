import { useEffect, useState } from 'react';
import { textRequest } from '../../collaboration/TextWorkspace';

interface Illustrations {
  panels: { page: number; panel: number; text: string }[];
  jobs: { panelIndex: number; state: string; uploadId: string | null; code: string | null }[];
  maxMicrosPerPanel: number;
}

const errors: Record<string, string> = {
  GEMINI_PROJECT_NOT_APPROVED: 'В настройках Gemini разрешите генерацию для этого проекта.',
  GEMINI_KEY_UNAVAILABLE: 'Добавьте ключ Gemini в разделе «Администрирование».',
  GEMINI_GENERATION_DISABLED: 'На этом сервере генерация Gemini не подключена.',
  ACCESS_DENIED: 'Для генерации нужны права на редактирование и запуск ИИ в проекте.',
  AI_BUDGET_LIMIT: 'Лимита проекта недостаточно для генерации панели.',
  AI_BUDGET_REQUIRED: 'Установите лимит расходов на ИИ для проекта.',
  COMIC_SCRIPT_REVISION_CHANGED:
    'Сценарий изменился. Обновите страницу, чтобы открыть его текущую версию.',
  GEMINI_HTTP_401: 'Google отклонил ключ Gemini. Проверьте ключ в Google AI Studio.',
  GEMINI_HTTP_403:
    'Google отказал в доступе к Gemini. Проверьте разрешения ключа и проекта Google.',
  GEMINI_HTTP_404: 'Модель Nano Banana 2 недоступна для этого ключа.',
  GEMINI_HTTP_429: 'Google ограничил запросы. Проверьте квоту проекта Google.',
  GEMINI_IMAGE_UNAVAILABLE: 'Google вернул ответ без изображения.',
  GEMINI_IMAGE_REJECTED: 'Полученный файл не прошёл проверку.',
  GEMINI_IMAGE_CONVERSION_FAILED: 'VEGA не смогла преобразовать полученный JPEG в PNG.',
  GEMINI_LOCAL_SAVE_FAILED: 'Изображение получено, но VEGA не смогла сохранить его в проект.',
};

function illustrationError(error: unknown) {
  return (
    Object.entries(errors).find(([code]) => String(error).includes(code))?.[1] ??
    'Не удалось получить иллюстрацию. Проверьте статус и повторите попытку.'
  );
}

function PanelImage({ uploadId, label }: { uploadId: string; label: string }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const path = '/v1/assets/' + uploadId + '/download';
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = '';
    void fetch(path, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Image download failed');
        return response.blob();
      })
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob.slice(0, blob.size, 'image/png'));
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path]);
  return (
    <>
      {url && (
        <img src={url} alt={label} style={{ display: 'block', maxWidth: '100%', maxHeight: 420 }} />
      )}
      {failed && <p role="alert">Не удалось загрузить предпросмотр.</p>}
      <a href={path}>Скачать PNG</a>
    </>
  );
}

const activeStates = [
  'queued',
  'policy_check',
  'running',
  'waiting_external',
  'validating',
  'retry_wait',
];

export function ComicIllustrations({
  projectId,
  workId,
  revisionId,
  csrf,
  disabled,
}: {
  projectId: string;
  workId: string;
  revisionId: string;
  csrf: string;
  disabled: boolean;
}) {
  const path = `/v1/projects/${projectId}/creative/comics/${workId}/illustrations/${revisionId}`;
  const [data, setData] = useState<Illustrations>();
  const [epoch, setEpoch] = useState(0);
  const [submitting, setSubmitting] = useState<number | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const result: Illustrations = await textRequest(path, csrf);
        if (cancelled) return;
        setData(result);
        if (result.jobs.some((job) => activeStates.includes(job.state)))
          timer = setTimeout(() => void load(), 1800);
      } catch (e) {
        if (!cancelled) setError(illustrationError(e));
      }
    }
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [path, csrf, epoch]);

  async function generate(panelIndex: number) {
    setError('');
    setSubmitting(panelIndex);
    try {
      await textRequest(path, csrf, { panelIndex });
    } catch (e) {
      setError(illustrationError(e));
    } finally {
      setSubmitting(null);
      setEpoch((value) => value + 1);
    }
  }

  return (
    <section aria-label="Иллюстрации комикса">
      <h3>2. Иллюстрации по сценарию</h3>
      {data && (
        <p>
          В лимите проекта резервируется до ${(data.maxMicrosPerPanel / 1_000_000).toFixed(2)} за
          панель.
        </p>
      )}
      {error && (
        <p role="alert">
          {error}{' '}
          <button
            type="button"
            onClick={() => {
              setError('');
              setEpoch((value) => value + 1);
            }}
          >
            Обновить статус
          </button>
        </p>
      )}
      {!data && !error && <p role="status">Загружаем панели…</p>}
      {data?.panels.length === 0 && (
        <p>
          Добавьте в сценарий заголовки с номерами, например «Страница 1 · Панель 1», и сохраните
          версию.
        </p>
      )}
      {data?.panels.map((panel, index) => {
        const label = `Страница ${panel.page}, панель ${panel.panel}`;
        const job = data.jobs.find((item) => item.panelIndex === index);
        const running = job && activeStates.includes(job.state);
        return (
          <article key={index}>
            <h4>{label}</h4>
            {job?.uploadId && (
              <PanelImage key={job.uploadId} uploadId={job.uploadId} label={label} />
            )}
            {(running || submitting === index) && <p role="status">Иллюстрация создаётся…</p>}
            {job?.state === 'reconciliation_required' && (
              <p role="status">Google не подтвердил результат. Панель ждёт проверки расходов.</p>
            )}
            {job?.state === 'failed' && <p role="alert">{illustrationError(job.code)}</p>}
            {(!job || ['queued', 'retry_wait', 'failed', 'cancelled'].includes(job.state)) && (
              <button
                type="button"
                disabled={disabled || submitting !== null}
                onClick={() => void generate(index)}
              >
                {job?.state === 'queued' || job?.state === 'retry_wait'
                  ? 'Продолжить задачу'
                  : job
                    ? 'Повторить генерацию'
                    : 'Сгенерировать картинку'}
              </button>
            )}
          </article>
        );
      })}
    </section>
  );
}
