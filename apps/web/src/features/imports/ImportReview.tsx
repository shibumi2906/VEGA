import { useEffect, useState } from 'react';
import { screenplayBlockTypes } from '@vega/domain/screenplay';
import { textRequest } from '../collaboration/TextWorkspace';
import './imports.css';
interface Block {
  id: string;
  parentId: string | null;
  type: string;
  text: string;
  confidence: number;
  source: { start: number; end: number; page: number | null; bbox: number[] | null };
}
interface Corrections {
  blocks: { id: string; type: string; text: string; entityId: string | null }[];
  order: string[];
  reviewedIssues: string[];
  unsupportedConfirmed: boolean;
}
interface Job {
  id: string;
  version: number;
  status: string;
  title: string;
  format: string;
  original_hash: string;
  corrections: Partial<Corrections>;
  result: {
    parserVersion: string;
    sourceText: string;
    blocks: Block[];
    issues: { id: string; blockId: string | null; code: string; required: boolean }[];
    unsupported: string[];
  };
}
const labels: Record<string, string> = {
  scene_heading: 'Заголовок сцены',
  action: 'Действие',
  character: 'Персонаж',
  dialogue: 'Реплика',
  parenthetical: 'Ремарка',
  transition: 'Переход',
  shot: 'Кадр',
  act_heading: 'Акт',
  sequence_heading: 'Раздел',
  note: 'Заметка',
  hidden_note: 'Скрытая заметка',
  custom: 'Особый блок',
  dual_dialogue: 'Двойной диалог',
  dialogue_group: 'Группа диалога',
  montage: 'Монтаж',
};
const issueLabels: Record<string, string> = {
  LOW_CONFIDENCE: 'Проверьте распознавание текста и тип блока',
  PDF_READING_ORDER_REVIEW: 'Проверьте порядок чтения всех страниц',
  OCR_REQUIRES_MANUAL_REVIEW: 'Сверьте распознанный текст с изображением скана',
  AMBIGUOUS_TYPE: 'Уточните тип блока',
};
export function ImportReview({
  projectId,
  csrf,
  userId,
}: {
  projectId: string;
  csrf: string;
  userId: string;
}) {
  const [job, setJob] = useState<Job | null>(null),
    [corrections, setCorrections] = useState<Corrections>({
      blocks: [],
      order: [],
      reviewedIssues: [],
      unsupportedConfirmed: false,
    }),
    [dirty, setDirty] = useState(false),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [file, setFile] = useState<File | null>(null),
    [format, setFormat] = useState('fountain'),
    [encoding, setEncoding] = useState('utf-8'),
    [paste, setPaste] = useState(''),
    [jobId, setJobId] = useState(''),
    [lowOnly, setLowOnly] = useState(false),
    [active, setActive] = useState(''),
    [page, setPage] = useState(1),
    [image, setImage] = useState(''),
    [entities, setEntities] = useState<{ entity_id: string; label: string }[]>([]),
    [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const base = `/v1/projects/${projectId}/imports`,
    storageKey = `vega.import.${userId}.${projectId}`;
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(
        String(e).includes('IMPORT_PARSE_FAILED')
          ? 'Не удалось разобрать файл. Проверьте формат и кодировку. Повреждённые, зашифрованные или слишком сложные файлы не создают редакцию.'
          : String(e),
      );
    } finally {
      setBusy(false);
    }
  };
  const load = (value: Job) => {
    setJob(value);
    setJobId(value.id);
    localStorage.setItem(storageKey, value.id);
    setCorrections({
      blocks:
        value.corrections.blocks ??
        value.result.blocks.map((b) => ({ id: b.id, type: b.type, text: b.text, entityId: null })),
      order: value.corrections.order ?? value.result.blocks.map((b) => b.id),
      reviewedIssues: value.corrections.reviewedIssues ?? [],
      unsupportedConfirmed: value.corrections.unsupportedConfirmed ?? false,
    });
    setDirty(!value.corrections.blocks);
    setConfirmed(false);
    setActive(value.result.blocks[0]?.id ?? '');
    setPage(value.result.blocks[0]?.source.page ?? 1);
    setImage('');
  };
  useEffect(() => {
    setJob(null);
    setJobId(localStorage.getItem(storageKey) ?? '');
    void textRequest(`/v1/projects/${projectId}/canon`, csrf)
      .then((v) => setEntities(v.entities ?? []))
      .catch(() => setEntities([]));
  }, [projectId, csrf, storageKey]);
  useEffect(() => {
    setImage('');
    if (!job || !['pdf', 'ocr'].includes(job.format)) return;
    let disposed = false;
    void textRequest(base + '/' + job.id + '/source-page?page=' + page, csrf)
      .then((v) => {
        if (!disposed) setImage(v.image);
      })
      .catch((e) => {
        if (!disposed) setError(String(e));
      });
    return () => {
      disposed = true;
    };
  }, [job?.id, page, base, csrf]);
  const change = (next: Corrections) => {
    setCorrections(next);
    setDirty(true);
    setConfirmed(false);
  };
  const move = (id: string, direction: number) => {
    if (!job) return;
    const originals = new Map(job.result.blocks.map((b) => [b.id, b])),
      selected = originals.get(id)!,
      siblings = corrections.order.filter((v) => originals.get(v)!.parentId === selected.parentId),
      at = siblings.indexOf(id),
      target = siblings[at + direction];
    if (!target) return;
    const descendants = (root: string): string[] => [
      root,
      ...corrections.order.filter((v) => originals.get(v)!.parentId === root).flatMap(descendants),
    ];
    const moving = descendants(id),
      rest = corrections.order.filter((v) => !moving.includes(v)),
      targetGroup = descendants(target),
      insert =
        direction < 0
          ? rest.indexOf(target)
          : Math.max(...targetGroup.map((v) => rest.indexOf(v))) + 1;
    rest.splice(insert, 0, ...moving);
    change({ ...corrections, order: rest });
  };
  const pending =
      job?.result.issues.filter((i) => i.required && !corrections.reviewedIssues.includes(i.id)) ??
      [],
    ready =
      job?.status === 'review' &&
      !dirty &&
      !pending.length &&
      (!job.result.unsupported.length || corrections.unsupportedConfirmed);
  const selected = job?.result.blocks.find((b) => b.id === active);
  return (
    <section aria-label="Импорт сценария">
      <h3>Импорт сценария</h3>
      <p>Сначала проверьте распознанную структуру. Подтверждение создаст отдельный документ.</p>
      <label>
        Формат импорта
        <select
          value={format}
          onChange={(e) => {
            setFormat(e.target.value);
            setRequestKey(crypto.randomUUID());
          }}
        >
          {['fountain', 'fdx', 'docx', 'rtf', 'txt', 'paste', 'pdf', 'ocr'].map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
      </label>
      <label>
        Кодировка
        <select
          value={encoding}
          onChange={(e) => {
            setEncoding(e.target.value);
            setRequestKey(crypto.randomUUID());
          }}
        >
          {['utf-8', 'utf-16le', 'windows-1251', 'windows-1252'].map((e) => (
            <option key={e}>{e}</option>
          ))}
        </select>
      </label>
      <label>
        Файл сценария
        <input
          type="file"
          accept=".fountain,.fdx,.docx,.rtf,.txt,.pdf"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setRequestKey(crypto.randomUUID());
          }}
        />
      </label>
      {format === 'paste' && (
        <label>
          Текст для вставки
          <textarea
            value={paste}
            onChange={(e) => {
              setPaste(e.target.value);
              setRequestKey(crypto.randomUUID());
            }}
          />
        </label>
      )}
      <button
        disabled={busy || (format === 'paste' ? !paste : !file)}
        onClick={() =>
          void run(async () => {
            const bytes =
              format === 'paste'
                ? new TextEncoder().encode(paste)
                : new Uint8Array(await file!.arrayBuffer());
            if (bytes.length > 16 * 1024 * 1024) throw new Error('Файл превышает 16 MiB');
            let binary = '';
            for (const value of bytes) binary += String.fromCharCode(value);
            load(
              await textRequest(base, csrf, {
                requestKey,
                title: file?.name ?? 'Импортированный сценарий',
                format,
                encoding: format === 'paste' ? 'utf-8' : encoding,
                bytes: btoa(binary),
              }),
            );
            setMessage('Исходник сохранён. Проверьте обязательные замечания.');
          })
        }
      >
        Разобрать для проверки
      </button>
      <label>
        Номер импорта
        <input value={jobId} onChange={(e) => setJobId(e.target.value)} />
      </label>
      <button
        disabled={busy || !jobId}
        onClick={() =>
          void run(async () =>
            load(await textRequest(base + '/' + encodeURIComponent(jobId), csrf)),
          )
        }
      >
        Открыть импорт
      </button>
      {job && (
        <>
          <p>
            Состояние: {job.status}. SHA-256 исходника: {job.original_hash}
          </p>
          <label>
            <input
              type="checkbox"
              checked={lowOnly}
              onChange={(e) => setLowOnly(e.target.checked)}
            />
            Только сомнительные блоки
          </label>
          <div className="import-review-columns">
            <section aria-label="Исходная страница">
              <h4>Исходная страница</h4>
              {['pdf', 'ocr'].includes(job.format) && (
                <>
                  <label>
                    Страница источника
                    <select value={page} onChange={(e) => setPage(Number(e.target.value))}>
                      {[
                        ...new Set(
                          job.result.blocks
                            .map((b) => b.source.page)
                            .filter((p): p is number => p !== null),
                        ),
                      ].map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </label>
                  {image ? (
                    <img src={image} alt={'Исходная страница ' + page} />
                  ) : (
                    <p>Загрузка изображения страницы…</p>
                  )}
                </>
              )}
              <pre aria-label="Исходный текст">
                {selected
                  ? job.result.sourceText.slice(selected.source.start, selected.source.end)
                  : job.result.sourceText}
              </pre>
              {selected && (
                <p>
                  Страница {selected.source.page ?? '—'}, диапазон {selected.source.start}–
                  {selected.source.end}; координаты{' '}
                  {selected.source.bbox?.join(', ') ?? 'не применимы'}
                </p>
              )}
            </section>
            <section aria-label="Типизированное дерево">
              <h4>Типизированное дерево</h4>
              <ol>
                {corrections.order
                  .filter(
                    (id) =>
                      !lowOnly || job.result.blocks.find((b) => b.id === id)!.confidence < 0.85,
                  )
                  .map((id) => {
                    const original = job.result.blocks.find((b) => b.id === id)!,
                      edited = corrections.blocks.find((b) => b.id === id)!;
                    return (
                      <li key={id}>
                        <article aria-label={'Блок ' + id}>
                          <button
                            onClick={() => {
                              setActive(id);
                              if (original.source.page) setPage(original.source.page);
                            }}
                          >
                            Показать источник
                          </button>
                          <p>
                            {original.parentId ? 'Вложенный блок' : 'Верхний уровень'} · уверенность{' '}
                            {Math.round(original.confidence * 100)}%
                          </p>
                          <label>
                            Тип блока
                            <select
                              value={edited.type}
                              disabled={job.status !== 'review'}
                              onChange={(e) =>
                                change({
                                  ...corrections,
                                  blocks: corrections.blocks.map((b) =>
                                    b.id === id ? { ...b, type: e.target.value } : b,
                                  ),
                                })
                              }
                            >
                              {screenplayBlockTypes.map((t) => (
                                <option key={t} value={t}>
                                  {labels[t] ?? t}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            Текст блока
                            <textarea
                              value={edited.text}
                              disabled={job.status !== 'review'}
                              onFocus={() => {
                                setActive(id);
                                if (original.source.page) setPage(original.source.page);
                              }}
                              onChange={(e) =>
                                change({
                                  ...corrections,
                                  blocks: corrections.blocks.map((b) =>
                                    b.id === id ? { ...b, text: e.target.value } : b,
                                  ),
                                })
                              }
                            />
                          </label>
                          <label>
                            Сущность канона
                            <select
                              value={edited.entityId ?? ''}
                              disabled={job.status !== 'review'}
                              onChange={(e) =>
                                change({
                                  ...corrections,
                                  blocks: corrections.blocks.map((b) =>
                                    b.id === id ? { ...b, entityId: e.target.value || null } : b,
                                  ),
                                })
                              }
                            >
                              <option value="">Без привязки</option>
                              {entities.map((entity) => (
                                <option key={entity.entity_id} value={entity.entity_id}>
                                  {entity.label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <button disabled={job.status !== 'review'} onClick={() => move(id, -1)}>
                            Выше
                          </button>
                          <button disabled={job.status !== 'review'} onClick={() => move(id, 1)}>
                            Ниже
                          </button>
                        </article>
                      </li>
                    );
                  })}
              </ol>
            </section>
          </div>
          <section aria-label="Обязательная проверка">
            <h4>Обязательная проверка</h4>
            <p>Осталось замечаний: {pending.length}</p>
            {job.result.issues.map((issue) => (
              <label key={issue.id}>
                <input
                  type="checkbox"
                  disabled={job.status !== 'review'}
                  checked={corrections.reviewedIssues.includes(issue.id)}
                  onChange={(e) =>
                    change({
                      ...corrections,
                      reviewedIssues: e.target.checked
                        ? [...corrections.reviewedIssues, issue.id]
                        : corrections.reviewedIssues.filter((id) => id !== issue.id),
                    })
                  }
                />
                {issue.required ? 'Обязательно: ' : ''}
                {issueLabels[issue.code] ?? issue.code}
                {issue.blockId && (
                  <button
                    onClick={() => {
                      setActive(issue.blockId!);
                      setLowOnly(false);
                      const b = job.result.blocks.find((b) => b.id === issue.blockId);
                      if (b?.source.page) setPage(b.source.page);
                    }}
                  >
                    К источнику
                  </button>
                )}
              </label>
            ))}
          </section>
          {!!job.result.unsupported.length && (
            <>
              <h4>Ограничения формата</h4>
              <ul>
                {job.result.unsupported.map((v) => (
                  <li key={v}>{v}</li>
                ))}
              </ul>
              <label>
                <input
                  type="checkbox"
                  disabled={job.status !== 'review'}
                  checked={corrections.unsupportedConfirmed}
                  onChange={(e) =>
                    change({ ...corrections, unsupportedConfirmed: e.target.checked })
                  }
                />
                Ограничения просмотрены и приняты
              </label>
            </>
          )}
          <button
            disabled={busy || job.status !== 'review'}
            onClick={() =>
              void run(async () => {
                await textRequest(base + '/' + job.id + '/corrections', csrf, {
                  expectedVersion: job.version,
                  corrections,
                });
                load(await textRequest(base + '/' + job.id, csrf));
                setMessage('Исправления сохранены.');
              })
            }
          >
            Сохранить исправления
          </button>
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              disabled={!ready}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            Подтверждаю создание новой редакции
          </label>
          <button
            disabled={busy || !ready || !confirmed}
            onClick={() =>
              void run(async () => {
                const result = await textRequest(base + '/' + job.id + '/commit', csrf, {
                  expectedVersion: job.version,
                  confirm: true,
                });
                setJob(await textRequest(base + '/' + job.id, csrf));
                setMessage(
                  'Создана редакция ' +
                    result.revisionId +
                    '. Документ появится после обновления списка.',
                );
              })
            }
          >
            Создать редакцию из импорта
          </button>
          <button
            disabled={busy || job.status !== 'review'}
            onClick={() =>
              void run(async () => {
                await textRequest(base + '/' + job.id + '/cancel', csrf, {
                  expectedVersion: job.version,
                });
                setJob(await textRequest(base + '/' + job.id, csrf));
                setMessage('Импорт отменён.');
              })
            }
          >
            Отменить импорт
          </button>
        </>
      )}
      {busy && <p role="status">Обработка…</p>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
