import { RecordDetails } from './RecordDetails';
import { useEffect, useState } from 'react';
import { textRequest as rawRequest } from '../collaboration/TextWorkspace';
interface Item {
  id: string;
  title?: string;
  label?: string;
}
interface Issue {
  code: string;
  location: string;
  expected: string;
  actual: string;
  fix: string;
}
export function ReleasesPanel({ projectId, csrf }: { projectId: string; csrf: string }) {
  const operation = (intent: string) => {
    const key = 'vega-operation:' + projectId + ':' + intent;
    let id = sessionStorage.getItem(key);
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
      id = crypto.randomUUID();
      sessionStorage.setItem(key, id);
    }
    return id;
  };
  const request = <T,>(path: string, body?: unknown) => rawRequest(path, csrf, body) as Promise<T>;
  const base = '/v1/projects/' + projectId + '/releases',
    [layouts, setLayouts] = useState<Item[]>([]),
    [profiles, setProfiles] = useState<Item[]>([]),
    [layout, setLayout] = useState(''),
    [profile, setProfile] = useState(''),
    [market, setMarket] = useState('*'),
    [check, setCheck] = useState(''),
    [issues, setIssues] = useState<Issue[]>([]),
    [candidate, setCandidate] = useState(''),
    [hash, setHash] = useState(''),
    [url, setUrl] = useState(''),
    [message, setMessage] = useState(''),
    [releases, setReleases] = useState<
      { id: string; market: string; revoke_reason: string | null }[]
    >([]),
    [busy, setBusy] = useState(false),
    [packSelection, setPackSelection] = useState<string[]>([]),
    [pack, setPack] = useState<{
      id: string;
      state: string;
      report?: unknown;
      error?: string;
    } | null>(null),
    [delivery, setDelivery] = useState(''),
    [deliveryState, setDeliveryState] = useState<unknown>(null);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch {
      setMessage(
        'Не удалось выполнить действие. Проверьте права, актуальность проверки и состояние задания.',
      );
    } finally {
      setBusy(false);
    }
  };
  const load = async () => {
    const [l, p, r] = await Promise.all([
      request<{ items: Item[] }>('/v1/projects/' + projectId + '/layouts'),
      request<{ items: Item[] }>('/v1/projects/' + projectId + '/production-profiles'),
      request<{ items: typeof releases }>(base),
    ]);
    setLayouts(l.items);
    setProfiles(p.items);
    setReleases(r.items);
  };
  useEffect(() => {
    void run(load);
  }, [projectId]);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  const post = <T,>(path: string, body: unknown) => request<T>(base + path, body);
  return (
    <section className="vega-tool-panel" aria-label="Выпуски" data-testid="releases">
      <h2>Проверка и выпуск</h2>
      <p>
        Цифровой PDF проверяется отдельно. Для промышленной печати требуется подтверждённый профиль
        типографии и полный валидатор PDF/X.
      </p>
      <label>
        Версия макета
        <select
          value={layout}
          onChange={(e) => {
            setLayout(e.target.value);
            setCheck('');
          }}
        >
          <option value="">Выберите версию</option>
          {layouts.map((l) => (
            <option key={l.id} value={l.id}>
              {l.title} · {l.id}
            </option>
          ))}
        </select>
      </label>
      <label>
        Версия профиля
        <select
          value={profile}
          onChange={(e) => {
            setProfile(e.target.value);
            setCheck('');
          }}
        >
          <option value="">Выберите профиль</option>
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label} · {p.id}
            </option>
          ))}
        </select>
      </label>
      <label>
        Рынок
        <input
          value={market}
          onChange={(e) => {
            setMarket(e.target.value);
            setCheck('');
          }}
        />
      </label>
      <button
        disabled={busy || !layout || !profile}
        onClick={() =>
          void run(async () => {
            const r = await post<{ id: string; issues: Issue[]; ready: boolean }>('/preflight', {
              layoutId: layout,
              profileId: profile,
              market,
            });
            setIssues(r.issues);
            setCheck(r.ready ? r.id : '');
            setMessage(
              r.ready ? 'Входные данные проверены' : 'Выпуск заблокирован: исправьте замечания',
            );
          })
        }
      >
        Проверить входные данные
      </button>
      {issues.map((i, n) => (
        <p key={n}>
          {i.location}: {i.actual}. Ожидается: {i.expected}. {i.fix}
        </p>
      ))}
      <button
        disabled={busy || !check}
        onClick={() =>
          void run(async () => {
            const r = await post<{ id: string }>('/build', { checkId: check });
            setCandidate(r.id);
            setMessage(
              'Сборка поставлена в очередь. После обработки задания откройте конечный файл.',
            );
          })
        }
      >
        Собрать кандидат
      </button>
      <label>
        Задание кандидата
        <input
          value={candidate}
          onChange={(e) => {
            setCandidate(e.target.value);
            setHash('');
            setUrl('');
          }}
        />
      </label>
      <button
        disabled={busy || !candidate}
        onClick={() =>
          void run(async () => {
            const r = await request<{
                bytes: string;
                artifactHash: string;
                previewSourceHash: string;
              }>(base + '/candidates/' + candidate),
              bytes = Uint8Array.from(atob(r.bytes), (c) => c.charCodeAt(0)),
              digest = Array.from(
                new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
                (v) => v.toString(16).padStart(2, '0'),
              ).join('');
            if (digest !== r.artifactHash || digest !== r.previewSourceHash)
              throw new Error('RELEASE_ARTIFACT_HASH');
            setHash(digest);
            setUrl(URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })));
            setMessage('Проверены конечные байты кандидата');
          })
        }
      >
        Открыть конечный файл
      </button>
      {url && (
        <>
          <p>SHA-256: {hash}</p>
          <a href={url} download="vega-release.pdf">
            Скачать проверенный PDF
          </a>
          <iframe title="Просмотр конечного PDF" src={url} style={{ width: '100%', height: 600 }} />
        </>
      )}
      <button
        disabled={busy || !hash}
        onClick={() =>
          void run(async () => {
            const r = await post<{ id: string }>('/approve', {
              candidateId: candidate,
              artifactHash: hash,
              market,
              operationId: operation('approve:' + candidate + ':' + hash + ':' + market),
            });
            setMessage('Выпуск утверждён: ' + r.id);
            await load();
          })
        }
      >
        Утвердить выпуск
      </button>
      <button disabled={busy} onClick={() => void run(load)}>
        Обновить список
      </button>
      <fieldset disabled={busy}>
        <legend>Комплект утверждённых выпусков</legend>
        <p>Выберите до восьми выпусков. Комплект содержит PDF и отчёт о версиях и проверках.</p>
        {releases
          .filter((r) => !r.revoke_reason)
          .map((r) => (
            <label key={r.id}>
              <input
                type="checkbox"
                checked={packSelection.includes(r.id)}
                disabled={packSelection.length >= 8 && !packSelection.includes(r.id)}
                onChange={(e) => {
                  setPackSelection((ids) =>
                    e.target.checked ? [...ids, r.id] : ids.filter((id) => id !== r.id),
                  );
                }}
              />
              {r.market} · {r.id}
            </label>
          ))}
        <button
          disabled={!packSelection.length}
          onClick={() =>
            void run(async () => {
              const next = await post<NonNullable<typeof pack>>('/packs', {
                releaseIds: packSelection,
                requestId: operation('pack:' + packSelection.join(',')),
              });
              setPack(next);
            })
          }
        >
          Собрать комплект
        </button>
        {pack && (
          <>
            <p role="status">
              Состояние комплекта:{' '}
              {(
                {
                  queued: 'в очереди',
                  running: 'собирается',
                  completed: 'готов',
                  failed: 'ошибка сборки',
                  cancelled: 'отменён',
                  retry_wait: 'ожидает повтора',
                } as Record<string, string>
              )[pack.state] ?? pack.state}
            </p>
            {pack.error && <p>Ошибка задания: {pack.error}</p>}
            <button
              onClick={() =>
                void run(async () => {
                  setPack(await request<NonNullable<typeof pack>>(base + '/packs/' + pack.id));
                })
              }
            >
              Проверить состояние комплекта
            </button>
            <button
              disabled={pack.state !== 'completed'}
              onClick={() =>
                void run(async () => {
                  const file = await request<{ name: string; bytes: string }>(
                    base + '/packs/' + pack.id + '/download',
                  );
                  const blobUrl = URL.createObjectURL(
                    new Blob([Uint8Array.from(atob(file.bytes), (char) => char.charCodeAt(0))], {
                      type: 'application/zip',
                    }),
                  );
                  const link = document.createElement('a');
                  link.href = blobUrl;
                  link.download = file.name;
                  link.click();
                  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
                })
              }
            >
              Скачать комплект ZIP
            </button>
            <RecordDetails label="Отчёт комплекта" records={pack.report ? [pack.report] : []} />
          </>
        )}
      </fieldset>
      {releases.map((r) => (
        <div key={r.id}>
          <span>
            {r.id} · {r.market} · {r.revoke_reason ? 'Отозван: ' + r.revoke_reason : 'Утверждён'}
          </span>
          {!r.revoke_reason && (
            <button
              onClick={() =>
                void run(async () => {
                  const result = await rawRequest(
                    '/v1/projects/' + projectId + '/distribution',
                    csrf,
                    {
                      releaseId: r.id,
                      operationId: operation('send:' + r.id),
                      metadata: {
                        version: 1,
                        title: 'Тестовый выпуск VEGA',
                        locale: 'ru',
                        description: 'Только локальный симулятор',
                      },
                      scenario: 'success',
                    },
                  );
                  setDelivery(result.id);
                  setDeliveryState(result);
                })
              }
            >
              Отправить в тестовый канал
            </button>
          )}
          {!r.revoke_reason && (
            <button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await post('/' + r.id + '/revoke', {
                    reason: 'Отзыв выпуска утверждающим через интерфейс',
                  });
                  await load();
                })
              }
            >
              Отозвать выпуск
            </button>
          )}
        </div>
      ))}
      <label>
        Операция тестового канала
        <input value={delivery} onChange={(e) => setDelivery(e.target.value)} />
      </label>
      <button
        disabled={!delivery}
        onClick={() =>
          void run(async () =>
            setDeliveryState(
              await rawRequest('/v1/projects/' + projectId + '/distribution/' + delivery, csrf),
            ),
          )
        }
      >
        Состояние отправки
      </button>
      <button
        disabled={!delivery}
        onClick={() =>
          void run(async () =>
            setDeliveryState(
              await rawRequest(
                '/v1/projects/' + projectId + '/distribution/' + delivery + '/reconcile',
                csrf,
                {},
              ),
            ),
          )
        }
      >
        Сверить неизвестный исход
      </button>
      <button
        disabled={!delivery}
        onClick={() =>
          void run(async () =>
            setDeliveryState(
              await rawRequest(
                '/v1/projects/' + projectId + '/distribution/' + delivery + '/recall',
                csrf,
                {},
              ),
            ),
          )
        }
      >
        Отозвать из тестового канала
      </button>
      <p>
        Симулятор не выполняет реальную внешнюю публикацию. Отзыв из канала отделён от отзыва
        выпуска.
      </p>
      <RecordDetails
        label="Состояние отправки"
        records={deliveryState === null ? [] : [deliveryState]}
      />
      <p role="status">{message}</p>
    </section>
  );
}
