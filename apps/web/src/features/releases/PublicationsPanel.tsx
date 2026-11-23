import { useEffect, useState } from 'react';
import { textRequest } from '../collaboration/TextWorkspace';
import { RecordDetails } from './RecordDetails';

type Product = 'book' | 'coloring' | 'comic' | 'image';
type Version = { id: string; version: number; title?: string; label?: string; purpose?: string };
type Export = {
  id: string;
  state: string;
  bytes?: string | null;
  report?: { code?: string };
  toolchain?: { report: unknown };
};
const products: Record<Product, string> = {
  book: 'Иллюстрированная книга',
  coloring: 'Раскраска',
  comic: 'Комикс',
  image: 'Отдельное изображение',
};
const states: Record<string, string> = {
  queued: 'В очереди',
  running: 'Собирается',
  completed: 'Готово',
  failed: 'Ошибка выпуска',
};
const caption = (v: Version) => `${v.title ?? v.label ?? v.id} · v${v.version}`;
function publicationIssue(code: string) {
  const page = code.match(/(?:_PAGE_|:page\.)(\d+)/)?.[1];
  const location = page ? `Страница ${page}. ` : '';
  if (code.includes('LINE_TOO_THIN')) return location + 'Утолстите линии контура.';
  if (code.includes('MARGIN_OVERFLOW') || code.includes('SAFE_AREA'))
    return location + 'Переместите элементы внутрь безопасной зоны.';
  if (code.includes('OPEN_REGION')) return location + 'Замкните контур рисунка.';
  if (code.startsWith('PUBLICATION_RESOLUTION'))
    return (
      location +
      'Для печати недостаточно пикселей. Уменьшите размер размещения или замените изображение.'
    );
  if (code.includes('GEOMETRY'))
    return location + 'Размеры или поля не совпадают с выбранным профилем.';
  if (code.startsWith('STUDIO_TEXT_OVERFLOW'))
    return 'Сократите реплики или увеличьте поля для текста.';
  if (code === 'PUBLICATION_LAYOUT_APPROVAL_REQUIRED')
    return 'Утвердите все развороты выбранной версии макета.';
  if (code === 'PUBLICATION_PRINTER_QUALIFICATION_REQUIRED')
    return 'Этот профиль типографии пока не прошёл проверку производственного экспорта.';
  return code;
}

export function PublicationsPanel({ projectId, csrf }: { projectId: string; csrf: string }) {
  const base = '/v1/projects/' + projectId;
  const [kind, setKind] = useState<Product>('book');
  const [profiles, setProfiles] = useState<Version[]>([]);
  const [layouts, setLayouts] = useState<Version[]>([]);
  const [sources, setSources] = useState<Version[]>([]);
  const [profileId, setProfile] = useState('');
  const [sourceId, setSource] = useState('');
  const [coverId, setCover] = useState('');
  const [ordered, setOrdered] = useState<string[]>([]);
  const [language, setLanguage] = useState('');
  const [languages, setLanguages] = useState<{ id: string; language: string }[]>([]);
  const [review, setReview] = useState('');
  const [crop, setCrop] = useState({ x: 0, y: 0, width: 0, height: 0 });
  const [useCrop, setUseCrop] = useState(false);
  const [job, setJob] = useState<Export | null>(null);
  const [history, setHistory] = useState<
    { id: string; product: Product; label: string; created_at: string }[]
  >([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const taskKey = 'vega-publication:' + projectId;
  const request = (path: string, body?: unknown) => textRequest(path, csrf, body);
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try {
      await work();
    } catch (error) {
      const detail = error instanceof Error ? error.message : '';
      const code = detail.match(/(?:PUBLICATION|COLORING|COMIC|ACCESS)_[A-Z0-9_]+/)?.[0];
      setMessage(
        code
          ? publicationIssue(code)
          : 'Не удалось выполнить действие. Проверьте версии и права доступа.',
      );
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    const id = sessionStorage.getItem(taskKey);
    if (id) void run(async () => setJob(await request('/v1/studios/exports/' + id)));
    void request(base + '/releases/publications')
      .then((result) => setHistory(result.items))
      .catch(() => {});
  }, [taskKey]);
  useEffect(() => {
    let active = true;
    const path = {
      book: '/layouts',
      coloring: '/coloring',
      comic: '/visual/comics',
      image: '',
    }[kind];
    const list =
      kind === 'image'
        ? request('/v1/resources?projectId=' + projectId).then((result) => ({
            items: result.items
              .filter(
                (v: { state: string; mime: string }) =>
                  v.state === 'clean' && v.mime === 'image/png',
              )
              .map((v: { versionId: string; name: string; version: number }) => ({
                id: v.versionId,
                title: v.name,
                version: v.version,
              })),
          }))
        : request(base + path);
    void Promise.all([list, request(base + '/layouts'), request(base + '/production-profiles')])
      .then(([items, layoutList, profileList]) => {
        if (!active) return;
        setSources(items.items);
        setLayouts(layoutList.items);
        setProfiles(profileList.items);
      })
      .catch(() => {
        if (active) setMessage('Не удалось загрузить версии для выпуска.');
      });
    return () => {
      active = false;
    };
  }, [kind, projectId, csrf]);
  useEffect(() => {
    if (
      !job ||
      !['queued', 'running', 'retry_wait', 'validating', 'policy_check'].includes(job.state)
    )
      return;
    const timer = window.setTimeout(() => {
      void request('/v1/studios/exports/' + job.id)
        .then(setJob)
        .catch(() => setMessage('Не удалось обновить состояние выпуска.'));
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [job, csrf]);
  const options = (items: Version[]) =>
    items.map((v) => (
      <option key={v.id} value={v.id}>
        {caption(v)}
      </option>
    ));
  const compatible = profiles.filter(
    (v) =>
      v.purpose === 'test-print' ||
      ((kind === 'image' || kind === 'comic') && v.purpose === 'digital-image'),
  );
  const ready =
    profileId && (kind === 'coloring' ? ordered.length : sourceId) && (kind !== 'book' || coverId);
  function move(index: number, direction: number) {
    setOrdered((before) => {
      const next = [...before];
      [next[index], next[index + direction]] = [next[index + direction]!, next[index]!];
      return next;
    });
  }
  return (
    <section className="vega-tool-panel" aria-label="Выпуск готовой продукции">
      <h2>Выпуск готовой продукции</h2>
      <p>
        Печатный шаблон VEGA предназначен для контрольных файлов. Профиль типографии «Репаблика»
        требует отдельной приёмки.
      </p>
      <fieldset disabled={busy}>
        <label>
          Вид продукции
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as Product);
              setSource('');
              setCover('');
              setProfile('');
              setLanguage('');
              setLanguages([]);
              setOrdered([]);
              setSources([]);
              setMessage('');
            }}
          >
            {Object.entries(products).map(([key, title]) => (
              <option key={key} value={key}>
                {title}
              </option>
            ))}
          </select>
        </label>
        <label>
          Профиль продукции
          <select value={profileId} onChange={(e) => setProfile(e.target.value)}>
            <option value="">Выберите версию профиля</option>
            {options(compatible)}
          </select>
        </label>
        {kind === 'coloring' ? (
          <div>
            <label>
              Добавить страницу раскраски
              <select
                value=""
                onChange={(e) => {
                  const id = e.target.value;
                  if (id && ordered.length < 24) setOrdered((items) => [...items, id]);
                }}
              >
                <option value="">Выберите страницу</option>
                {options(sources.filter((s) => !ordered.includes(s.id)))}
              </select>
            </label>
            <ol>
              {ordered.map((id, index) => (
                <li key={id}>
                  {caption(sources.find((item) => item.id === id) ?? { id, version: 0 })}
                  <button disabled={index === 0} onClick={() => move(index, -1)}>
                    Выше
                  </button>
                  <button disabled={index === ordered.length - 1} onClick={() => move(index, 1)}>
                    Ниже
                  </button>
                  <button
                    onClick={() => setOrdered((items) => items.filter((item) => item !== id))}
                  >
                    Убрать
                  </button>
                </li>
              ))}
            </ol>
            <label>
              Комментарий проверки контуров
              <textarea
                value={review}
                maxLength={2000}
                onChange={(e) => setReview(e.target.value)}
              />
            </label>
          </div>
        ) : (
          <label>
            {kind === 'book' ? 'Утверждённый макет блока' : 'Версия материала'}
            <select
              value={sourceId}
              onChange={(e) => {
                const id = e.target.value;
                setSource(id);
                setLanguage('');
                setLanguages([]);
                if (kind === 'comic' && id)
                  void run(async () => {
                    const row = await request(base + '/visual/comics/' + id);
                    setLanguages(row.document.languageLayers ?? []);
                  });
              }}
            >
              <option value="">Выберите версию</option>
              {options(sources)}
            </select>
          </label>
        )}
        {(kind === 'book' || kind === 'coloring') && (
          <label>
            Утверждённый макет обложки
            <select value={coverId} onChange={(e) => setCover(e.target.value)}>
              <option value="">{kind === 'book' ? 'Выберите обложку' : 'Без обложки'}</option>
              {options(layouts.filter((v) => v.id !== sourceId))}
            </select>
          </label>
        )}
        {kind === 'comic' && (
          <label>
            Язык реплик
            <select value={language} onChange={(e) => setLanguage(e.target.value)}>
              <option value="">Без реплик</option>
              {languages.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.language}
                </option>
              ))}
            </select>
          </label>
        )}
        {kind === 'image' && (
          <div>
            <label>
              <input
                type="checkbox"
                checked={useCrop}
                onChange={(e) => setUseCrop(e.target.checked)}
              />{' '}
              Задать кадр вручную
            </label>
            {useCrop &&
              (['x', 'y', 'width', 'height'] as const).map((key) => (
                <label key={key}>
                  {
                    {
                      x: 'Слева, пиксели',
                      y: 'Сверху, пиксели',
                      width: 'Ширина кадра, пиксели',
                      height: 'Высота кадра, пиксели',
                    }[key]
                  }
                  <input
                    type="number"
                    min={0}
                    max={16000}
                    value={crop[key]}
                    onChange={(e) => setCrop({ ...crop, [key]: Number(e.target.value) })}
                  />
                </label>
              ))}
          </div>
        )}
        <button
          disabled={!ready}
          onClick={() =>
            void run(async () => {
              const common = { kind, profileId };
              const input =
                kind === 'coloring'
                  ? { ...common, pageIds: ordered, review, ...(coverId ? { coverId } : {}) }
                  : {
                      ...common,
                      sourceId,
                      ...(kind === 'book' ? { coverId } : {}),
                      ...(kind === 'comic' ? { languageLayerId: language || null } : {}),
                      ...(kind === 'image' && useCrop ? { crop } : {}),
                    };
              const next = (await request(base + '/releases/publications', input)) as Export;
              sessionStorage.setItem(taskKey, next.id);
              setJob(await request('/v1/studios/exports/' + next.id));
              setHistory((await request(base + '/releases/publications')).items);
            })
          }
        >
          Утвердить выбранные версии и собрать выпуск
        </button>
      </fieldset>
      {history.length > 0 && (
        <label>
          История выпусков
          <select
            value={job?.id ?? ''}
            onChange={(e) => {
              const id = e.target.value;
              if (id)
                void run(async () => {
                  setJob(await request('/v1/studios/exports/' + id));
                  sessionStorage.setItem(taskKey, id);
                });
            }}
          >
            <option value="">Выберите выпуск</option>
            {history.map((item) => (
              <option key={item.id} value={item.id}>
                {products[item.product]} · {item.label} ·{' '}
                {new Date(item.created_at).toLocaleString('ru-RU')} · {item.id.slice(0, 8)}
              </option>
            ))}
          </select>
        </label>
      )}
      <p role="status">{message || (job && (states[job.state] ?? job.state))}</p>
      {job?.report?.code && <p role="alert">{publicationIssue(job.report.code)}</p>}
      {job?.bytes && job.state === 'completed' && (
        <button
          onClick={() => {
            const bytes = Uint8Array.from(atob(job.bytes!), (c) => c.charCodeAt(0));
            const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
            const link = document.createElement('a');
            link.href = url;
            link.download = 'vega-publication.zip';
            link.click();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
          }}
        >
          Скачать выпуск ZIP
        </button>
      )}
      <RecordDetails
        label="Отчёт выпуска"
        records={job?.toolchain?.report ? [job.toolchain.report] : []}
      />
    </section>
  );
}
