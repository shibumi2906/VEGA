import { useEffect, useRef, useState, type RefObject } from 'react';
import { textRequest } from '../collaboration/TextWorkspace';

const sourceErrors: Record<string, string> = {
  SESSION_REQUIRED: 'Сессия завершилась. Войдите в VEGA снова и повторите загрузку файла.',
  ACCESS_DENIED: 'Недостаточно прав для добавления материалов в этот проект.',
  CSRF_INVALID: 'Обновите страницу VEGA и повторите выбор файла.',
  SOURCE_PAGE_LIMIT: 'PDF содержит больше 30 страниц. Разделите его на части.',
  SOURCE_SIZE_LIMIT: 'Размер файла превышает 16 МБ.',
  SOURCE_TEXT_LIMIT: 'Извлечённый текст превышает 200 000 символов. Разделите документ.',
  SOURCE_ENCODING_INVALID:
    'Не удалось прочитать кодировку текста. Выберите Windows-1251 или UTF-16 и попробуйте снова.',
  SOURCE_TEXT_EMPTY: 'В документе не найден текст. Проверьте, что страницы читаемы.',
  SOURCE_FORMAT_INVALID: 'Выберите DOCX, TXT, MD или PDF. Старый формат DOC не поддерживается.',
};
interface Preview {
  filename: string;
  text: string;
  ocr: boolean;
  warnings: string[];
  rawText?: string;
  normalization?: {
    removedLines: number;
    joinedLines: number;
    uncertainLines: number;
    rawFallback: boolean;
  };
}
export function CreativeSourceUpload({
  projectId,
  csrf,
  sourceText,
  onApply,
  onBusyChange,
  onPreviewChange,
  fileInputRef,
}: {
  projectId: string;
  csrf: string;
  sourceText: string;
  onApply: (text: string) => void;
  onBusyChange: (busy: boolean) => void;
  onPreviewChange: (pending: boolean) => void;
  fileInputRef?: RefObject<HTMLInputElement | null>;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [encoding, setEncoding] = useState('utf-8');
  const [processingFile, setProcessingFile] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const section = useRef<HTMLElement>(null);
  const hasPreview = preview !== null;
  useEffect(() => {
    if (busy || hasPreview || error) section.current?.scrollIntoView({ block: 'start' });
  }, [busy, hasPreview, error]);
  useEffect(() => {
    if (!busy) return;
    const started = Date.now();
    setElapsedSeconds(0);
    const timer = setInterval(
      () => setElapsedSeconds(Math.floor((Date.now() - started) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, [busy]);
  async function extract(file: File) {
    setError('');
    setMessage('');
    setPreview(null);
    onPreviewChange(false);
    if (!/\.(docx|txt|md|pdf)$/i.test(file.name)) {
      setError(sourceErrors.SOURCE_FORMAT_INVALID!);
      return;
    }
    if (!file.size || file.size > 16 * 1024 * 1024) {
      setError('Выберите непустой файл размером до 16 МБ.');
      return;
    }
    setProcessingFile(file.name);
    setBusy(true);
    onBusyChange(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('READ_FAILED'));
        reader.onload = () => resolve(String(reader.result).split(',')[1]!);
        reader.readAsDataURL(file);
      });
      setPreview(
        await textRequest(`/v1/projects/${projectId}/creative/sources/extract`, csrf, {
          filename: file.name,
          base64,
          encoding,
        }),
      );
      onPreviewChange(true);
    } catch (e) {
      setError(
        Object.entries(sourceErrors).find(([code]) => String(e).includes(code))?.[1] ??
          'Не удалось извлечь текст. Документ может быть повреждён, защищён паролем или слишком сложным для обработки. Проверьте файл и доступ к сервису.',
      );
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }
  const combined = preview
    ? [sourceText.trim(), `--- Источник: ${preview.filename} ---\n${preview.text.trim()}`]
        .filter(Boolean)
        .join('\n\n')
    : sourceText;
  return (
    <section
      ref={section}
      className="creative-source-upload"
      aria-label="Прикрепление исходных материалов"
    >
      <div className="creative-step">
        <span>＋</span>
        <h2>Добавить файл</h2>
      </div>
      <p>
        DOCX, TXT, MD или PDF до 16 МБ. Для PDF — до 30 страниц, включая сканы. Извлекается текст;
        изображения и оформление в задание не передаются.
      </p>
      <label>
        Файл с материалами
        <input
          ref={fileInputRef}
          type="file"
          accept=".docx,.txt,.md,.pdf"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void extract(file);
          }}
        />
      </label>
      <details>
        <summary>Кодировка TXT / MD</summary>
        <label>
          Кодировка файла
          <select value={encoding} disabled={busy} onChange={(e) => setEncoding(e.target.value)}>
            <option value="utf-8">UTF-8 (обычно)</option>
            <option value="windows-1251">Windows-1251</option>
            <option value="utf-16le">UTF-16 LE</option>
          </select>
        </label>
      </details>
      {busy && (
        <div role="status">
          <strong>Обрабатываем файл «{processingFile}»</strong>
          <progress aria-label="Извлечение текста из файла" />
          <p>
            Извлекаем текст. Распознавание PDF-сканов может занять несколько минут. Генерация пока
            не запускается.
          </p>
          <span aria-live="off">
            Прошло {Math.floor(elapsedSeconds / 60)} мин {elapsedSeconds % 60} с
          </span>
        </div>
      )}
      {error && (
        <p role="alert" className="vega-notice vega-notice-error">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="vega-notice">
          {message}
        </p>
      )}
      {preview && (
        <div className="creative-source-preview">
          <strong>{preview.filename}</strong>
          <p role="status">
            {preview.ocr
              ? 'Текст распознан с помощью OCR. Проверьте имена, числа и порядок чтения.'
              : 'Текст извлечён. Проверьте полноту и порядок чтения.'}{' '}
            Иллюстрации и оформление не анализировались.
          </p>
          {preview.normalization && (
            <div className="vega-notice">
              <p>
                Подготовлен очищенный текст: исключено {preview.normalization.removedLines} строк,
                похожих на OCR-мусор, объединено {preview.normalization.joinedLines} переносов
                внутри абзацев. Слова и имена автоматически не исправляются.
              </p>
              {!!preview.normalization.uncertainLines && (
                <p>
                  Неуверенно распознано строк: {preview.normalization.uncertainLines}. Проверьте их
                  по PDF, особенно имена и числа.
                </p>
              )}
              {preview.normalization.rawFallback && (
                <p>
                  Надёжно отделить текст от рисунков не удалось. Показан исходный OCR — требуется
                  ручная проверка.
                </p>
              )}
              <details>
                <summary>Исходный OCR до очистки</summary>
                <textarea
                  aria-label="Исходный OCR до очистки"
                  rows={8}
                  readOnly
                  value={preview.rawText ?? ''}
                />
              </details>
            </div>
          )}
          {!!preview.warnings.length && (
            <p>
              Документ содержит элементы, которые могут быть переданы неточно: например, таблицы,
              изображения или колонтитулы. Проверьте текст ниже.
            </p>
          )}
          <label>
            Текст из файла
            <textarea
              aria-label="Текст из файла"
              rows={10}
              maxLength={200000}
              value={preview.text}
              onChange={(e) => setPreview({ ...preview, text: e.target.value })}
            />
          </label>
          <p>
            {combined.length.toLocaleString('ru')} / 50 000 символов исходных материалов вместе с
            заметками.
          </p>
          {combined.length > 50000 && (
            <p role="alert">
              Сократите текст перед добавлением. Он не будет обрезан автоматически.
            </p>
          )}
          <div className="creative-source-actions">
            <button
              type="button"
              onClick={() => {
                setPreview(null);
                onPreviewChange(false);
              }}
            >
              Не добавлять
            </button>
            <button
              type="button"
              className="vega-primary"
              disabled={!preview.text.trim() || combined.length > 50000}
              onClick={() => {
                onApply(combined);
                onPreviewChange(false);
                setMessage(
                  `Текст из «${preview.filename}» добавлен в исходные материалы. Можно прикрепить следующий файл.`,
                );
                setPreview(null);
              }}
            >
              Добавить текст к заданию
            </button>
          </div>
        </div>
      )}
      <small>
        Файл обрабатывается на сервере без вызова GPT. Текст попадёт в генерацию после добавления и
        подтверждения задания. Оригинал не сохраняется в библиотеке.
      </small>
    </section>
  );
}
