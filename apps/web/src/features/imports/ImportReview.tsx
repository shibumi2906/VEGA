import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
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
      setError(String(e).includes(ui('ui.bbfd7092fbe2')) ? ui('ui.a8345ec82eb7') : String(e));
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
        if (!disposed) setError(operatorError(e));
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
    <section aria-label={ui('ui.c091967b9aed')}>
      <h3>{ui('ui.c091967b9aed')}</h3>
      <p>{ui('ui.be720136d98a')}</p>
      <label>
        {ui('ui.802ece426c01')}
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
        {ui('ui.e524088a49ca')}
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
        {ui('ui.8fb1ad03d3f0')}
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
          {ui('ui.5a3b1da10025')}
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
            setMessage(ui('ui.924005b7368c'));
          })
        }
      >
        {ui('ui.b526fa822dc9')}
      </button>
      <label>
        {ui('ui.bc62e1eda0e4')}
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
        {ui('ui.80b24bc6cdb5')}
      </button>
      {job && (
        <>
          <p>
            {ui('ui.00755276f392')}
            {job.status}
            {ui('ui.3206d1f61132')}
            {job.original_hash}
          </p>
          <label>
            <input
              type="checkbox"
              checked={lowOnly}
              onChange={(e) => setLowOnly(e.target.checked)}
            />
            {ui('ui.4b2ce857345b')}
          </label>
          <div className="import-review-columns">
            <section aria-label={ui('ui.e6fd13df7598')}>
              <h4>{ui('ui.e6fd13df7598')}</h4>
              {['pdf', 'ocr'].includes(job.format) && (
                <>
                  <label>
                    {ui('ui.7c7e36e6feb4')}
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
                    <p>{ui('ui.70805fb58684')}</p>
                  )}
                </>
              )}
              <pre aria-label={ui('ui.290773056a2d')}>
                {selected
                  ? job.result.sourceText.slice(selected.source.start, selected.source.end)
                  : job.result.sourceText}
              </pre>
              {selected && (
                <p>
                  {ui('ui.225e004e10d0')}
                  {selected.source.page ?? '—'}
                  {ui('ui.5e54584f1ed9')}
                  {selected.source.start}–{selected.source.end}
                  {ui('ui.dbee8f84512f')} {selected.source.bbox?.join(', ') ?? 'не применимы'}
                </p>
              )}
            </section>
            <section aria-label={ui('ui.c2fe98d36d77')}>
              <h4>{ui('ui.c2fe98d36d77')}</h4>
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
                            {ui('ui.34b1bba55844')}
                          </button>
                          <p>
                            {original.parentId ? 'Вложенный блок' : 'Верхний уровень'}
                            {ui('ui.3a2502008839')} {Math.round(original.confidence * 100)}%
                          </p>
                          <label>
                            {ui('ui.629cca7265da')}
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
                            {ui('ui.b3d9aac76f06')}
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
                            {ui('ui.6cfc3582bb8f')}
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
                              <option value="">{ui('ui.9d43b7c6f8c4')}</option>
                              {entities.map((entity) => (
                                <option key={entity.entity_id} value={entity.entity_id}>
                                  {entity.label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <button disabled={job.status !== 'review'} onClick={() => move(id, -1)}>
                            {ui('ui.357ccc3e75b9')}
                          </button>
                          <button disabled={job.status !== 'review'} onClick={() => move(id, 1)}>
                            {ui('ui.443c49da2a36')}
                          </button>
                        </article>
                      </li>
                    );
                  })}
              </ol>
            </section>
          </div>
          <section aria-label={ui('ui.87e0c7ce308d')}>
            <h4>{ui('ui.87e0c7ce308d')}</h4>
            <p>
              {ui('ui.24ecadb9188c')}
              {pending.length}
            </p>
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
                    {ui('ui.21ec904c0106')}
                  </button>
                )}
              </label>
            ))}
          </section>
          {!!job.result.unsupported.length && (
            <>
              <h4>{ui('ui.f6216d8ec0ac')}</h4>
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
                {ui('ui.37b3f51e4be7')}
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
                setMessage(ui('ui.3bb7743705f3'));
              })
            }
          >
            {ui('ui.3267067a6d13')}
          </button>
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              disabled={!ready}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            {ui('ui.b23e923daa45')}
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
                setMessage(ui('ui.4c278e234fdf') + result.revisionId + ui('ui.1488f19e5bad'));
              })
            }
          >
            {ui('ui.93818827df0a')}
          </button>
          <button
            disabled={busy || job.status !== 'review'}
            onClick={() =>
              void run(async () => {
                await textRequest(base + '/' + job.id + '/cancel', csrf, {
                  expectedVersion: job.version,
                });
                setJob(await textRequest(base + '/' + job.id, csrf));
                setMessage(ui('ui.d808a0f312ea'));
              })
            }
          >
            {ui('ui.0e8b4ceee84d')}
          </button>
        </>
      )}
      {busy && <p role="status">{ui('ui.79e1b445ed55')}</p>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
