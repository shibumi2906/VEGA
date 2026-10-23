import { useEffect, useState } from 'react';
import { textRequest } from '../collaboration/TextWorkspace';
import { RecordDetails } from '../releases/RecordDetails';
interface Delivery {
  id: string;
  state: string;
  release_id: string;
  external_id: string | null;
  attempts: number;
}
interface Capabilities {
  id: string;
  simulator: boolean;
  publish: boolean;
  recall: boolean;
  statistics: boolean;
  advertising?: boolean;
  monetization?: boolean;
  feed?: boolean;
}
interface Snapshot {
  availability: string;
  asOf: string;
  metrics: { name: string; value: number; unit: string; currency: string | null }[];
}
const states: Record<string, string> = {
  queued: 'В очереди',
  sending: 'Отправляется',
  unknown: 'Требуется сверка',
  published: 'Опубликовано',
  recalled: 'Отозвано',
  not_found: 'Не найдено в канале',
  failed: 'Ошибка',
};
export function DistributionCenter({ projectId, csrf }: { projectId: string; csrf: string }) {
  const base = '/v1/projects/' + projectId + '/distribution';
  const [cap, setCap] = useState<Capabilities | null>(null),
    [items, setItems] = useState<Delivery[]>([]),
    [releases, setReleases] = useState<{ id: string; revoke_reason: string | null }[]>([]);
  const [release, setRelease] = useState(''),
    [title, setTitle] = useState(''),
    [description, setDescription] = useState(''),
    [locale, setLocale] = useState('ru'),
    [category, setCategory] = useState(''),
    [rights, setRights] = useState(''),
    [age, setAge] = useState('all');
  const [preview, setPreview] = useState<unknown>(null),
    [previewKey, setPreviewKey] = useState(''),
    [snapshot, setSnapshot] = useState<Snapshot | null>(null),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  const metadata = {
    version: 1,
    title,
    description,
    locale,
    category,
    rights,
    ageRating: age,
    ads: false,
  };
  const intent = JSON.stringify({ releaseId: release, metadata });
  const body = () => {
    const key = 'vega-distribution:' + projectId + ':' + intent;
    let operationId = sessionStorage.getItem(key);
    if (!operationId) {
      operationId = crypto.randomUUID();
      sessionStorage.setItem(key, operationId);
    }
    return { releaseId: release, operationId, metadata };
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch {
      setMessage(
        'Операция не выполнена. Проверьте права, подтверждение MFA и доступность сервиса.',
      );
    } finally {
      setBusy(false);
    }
  };
  const load = async () => {
    const c = (await textRequest(base + '/capabilities', csrf)) as Capabilities;
    const d = (await textRequest(base, csrf)) as { items: Delivery[] };
    const r = (await textRequest('/v1/projects/' + projectId + '/releases', csrf)) as {
      items: { id: string; revoke_reason: string | null }[];
    };
    setCap(c);
    setItems(d.items);
    setReleases(r.items.filter((x) => !x.revoke_reason));
  };
  useEffect(() => {
    void run(load);
  }, [projectId]); // Project component is remounted on project change.
  return (
    <section data-testid="distribution-center" className="vega-tool-panel" aria-label="Дистрибуция">
      <h2>Центр дистрибуции и статистики</h2>
      <p>
        {cap?.simulator
          ? 'Локальный симулятор. Реальной внешней публикации и данных аудитории нет.'
          : 'Канал ещё не загружен.'}
      </p>
      <label>
        Канал
        <select aria-label="Канал" value={cap?.id ?? ''} disabled>
          <option value={cap?.id ?? ''}>
            {cap?.simulator ? 'Симулятор VEGA' : 'Нет доступного канала'}
          </option>
        </select>
      </label>
      <p>
        Отзыв: {cap?.recall ? 'доступен' : 'недоступен'}. Реклама:{' '}
        {cap?.advertising ? 'доступна' : 'не поддерживается'}. Монетизация:{' '}
        {cap?.monetization ? 'доступна' : 'не поддерживается'}. Лента:{' '}
        {cap?.feed ? 'доступна' : 'не поддерживается'}.
      </p>
      <label>
        Выпуск для публикации
        <select
          aria-label="Выпуск для публикации"
          value={release}
          onChange={(e) => setRelease(e.target.value)}
        >
          <option value="">Выберите утверждённый выпуск</option>
          {releases.map((r) => (
            <option key={r.id} value={r.id}>
              {r.id}
            </option>
          ))}
        </select>
      </label>
      <label>
        Название публикации
        <input
          aria-label="Название публикации"
          value={title}
          maxLength={300}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label>
        Описание публикации
        <textarea
          aria-label="Описание публикации"
          value={description}
          maxLength={4000}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <label>
        Язык публикации
        <input
          aria-label="Язык публикации"
          value={locale}
          onChange={(e) => setLocale(e.target.value)}
          placeholder="ru, pt-BR, zh-Hans"
        />
      </label>
      <label>
        Категория публикации
        <input
          aria-label="Категория публикации"
          value={category}
          maxLength={500}
          onChange={(e) => setCategory(e.target.value)}
        />
      </label>
      <label>
        Права публикации
        <input
          aria-label="Права публикации"
          value={rights}
          maxLength={500}
          onChange={(e) => setRights(e.target.value)}
        />
      </label>
      <label>
        Возрастной профиль
        <select
          aria-label="Возрастной профиль"
          value={age}
          onChange={(e) => setAge(e.target.value)}
        >
          {['all', '12+', '16+', '18+'].map((a) => (
            <option key={a} value={a}>
              {a === 'all' ? 'Для всех возрастов' : a}
            </option>
          ))}
        </select>
      </label>
      <p>Рекламные признаки: без рекламы; канал не поддерживает рекламную публикацию.</p>
      <button
        disabled={busy || !release || !title.trim()}
        onClick={() =>
          void run(async () => {
            const p = (await textRequest(base + '/preview', csrf, body())) as { issues: string[] };
            setPreview(p);
            setPreviewKey(p.issues.length ? '' : intent);
            setMessage(
              p.issues.length
                ? 'Канал не поддерживает выбранные параметры.'
                : 'Предпросмотр публикации готов.',
            );
          })
        }
      >
        Предпросмотр публикации
      </button>
      <RecordDetails label="Параметры публикации" records={preview ? [preview] : []} />
      {previewKey === intent && (
        <article aria-label="Предпросмотр метаданных публикации">
          <h3>{title}</h3>
          <p>{description}</p>
          <p>
            Язык: {locale}. Категория: {category || 'не указана'}. Возраст:{' '}
            {age === 'all' ? 'для всех возрастов' : age}.
          </p>
          <p>Права: {rights || 'не указаны'}. Без рекламы.</p>
          <p>Выпуск: {release}. Канал: локальный симулятор VEGA.</p>
        </article>
      )}
      <button
        disabled={busy || !cap?.publish || previewKey !== intent}
        onClick={() =>
          void run(async () => {
            await textRequest(base, csrf, body());
            setMessage('Публикация поставлена в очередь.');
            await load();
          })
        }
      >
        Поставить публикацию в очередь
      </button>
      <button disabled={busy} onClick={() => void run(load)}>
        Обновить дистрибуцию
      </button>
      {items.map((d) => (
        <article key={d.id}>
          <p>
            Операция {d.id}: {states[d.state] ?? 'Неизвестное состояние'}. Попыток: {d.attempts}.
            Внешний ID: {d.external_id ?? 'ещё не присвоен'}.
          </p>
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await textRequest(base + '/' + d.id + '/reconcile', csrf, {});
                await load();
              })
            }
          >
            Сверить состояние {d.id}
          </button>
          <button
            disabled={busy || !cap?.recall || d.state !== 'published'}
            onClick={() =>
              void run(async () => {
                await textRequest(base + '/' + d.id + '/recall', csrf, {});
                await load();
              })
            }
          >
            Отозвать публикацию {d.id}
          </button>
          <button
            disabled={busy || !cap?.statistics}
            onClick={() =>
              void run(async () =>
                setSnapshot(
                  (await textRequest(base + '/' + d.id + '/statistics', csrf)) as Snapshot,
                ),
              )
            }
          >
            Статистика {d.id}
          </button>
        </article>
      ))}
      {snapshot && (
        <div aria-label="Статистика канала">
          <p>
            По состоянию на {new Date(snapshot.asOf).toLocaleString('ru-RU')}.{' '}
            {snapshot.availability === 'unavailable'
              ? 'Данных нет. Это не нулевые показатели.'
              : ''}
          </p>
          {snapshot.metrics.map((m, i) => (
            <p key={i}>
              {m.name === 'views' ? 'Просмотры' : m.name === 'sales' ? 'Продажи' : 'Доход'}:{' '}
              {m.value} {m.unit === 'count' ? 'шт.' : m.currency}
            </p>
          ))}
        </div>
      )}
      <p role="status">{message}</p>
    </section>
  );
}
