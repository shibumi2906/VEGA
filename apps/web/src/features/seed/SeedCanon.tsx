import { useEffect, useState } from 'react';
interface Assumption {
  id: string;
  version: number;
  statement: string;
  decision: string;
  origin: string;
  source: string;
  significant: boolean;
}
interface SeedView {
  seeds: { id: string; version: number; data: { synopsis: string; origin: string } }[];
  assumptions: Assumption[];
}
interface CanonView {
  branches: { id: string; name: string }[];
  branchId: string | null;
  entities: { id: string; entity_id: string; kind: string; label: string; version: number }[];
  facts: { id: string; predicate: string; value: unknown; version: number }[];
}
export function SeedCanon({ projectId, csrf }: { projectId: string; csrf: string }) {
  const [seed, setSeed] = useState<SeedView>({ seeds: [], assumptions: [] }),
    [canon, setCanon] = useState<CanonView>({
      branches: [],
      branchId: null,
      entities: [],
      facts: [],
    }),
    [snapshots, setSnapshots] = useState<
      { id: string; kind: string; hash: string; manifest: unknown }[]
    >([]),
    [detail, setDetail] = useState<unknown>(null),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const base = '/v1/projects/' + projectId;
  async function api(path: string, body?: unknown, version?: number) {
    const r = await fetch(base + path, {
      ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrf,
        ...(version === undefined ? {} : { 'if-match': '"v' + version + '"' }),
      },
    });
    if (!r.ok) throw new Error('Канон: запрос отклонён ' + r.status);
    return r.json();
  }
  async function refresh(branchId?: string) {
    const [s, c] = (await Promise.all([
      api('/seed'),
      api('/canon' + (branchId ? '?branchId=' + branchId : '')),
    ])) as [SeedView, CanonView];
    setSeed(s);
    setCanon(c);
    if (c.branchId)
      setSnapshots(
        ((await api('/canon/snapshots?branchId=' + c.branchId)) as { items: typeof snapshots })
          .items,
      );
  }
  async function run(work: () => Promise<void>) {
    setError('');
    try {
      await work();
    } catch (e) {
      setError(String(e));
    }
  }
  useEffect(() => {
    void run(() => refresh());
  }, [projectId]);
  return (
    <section aria-label="Замысел и канон">
      <h3>Замысел и канон</h3>
      <button onClick={() => void run(() => refresh(canon.branchId ?? undefined))}>
        Обновить канон
      </button>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <form
        aria-label="Замысел"
        onSubmit={(e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget);
          void run(async () => {
            await api('/seed', {
              synopsis: String(d.get('synopsis')),
              ...(d.get('world') ? { world: String(d.get('world')) } : {}),
              ...(d.get('characters') ? { characters: String(d.get('characters')) } : {}),
            });
            setMessage('Замысел сохранён — введённые пользователем сведения');
            await refresh(canon.branchId ?? undefined);
          });
        }}
      >
        <label>
          Синопсис
          <textarea name="synopsis" required maxLength={100000} />
        </label>
        <label>
          Мир
          <textarea name="world" maxLength={100000} />
        </label>
        <label>
          Персонажи
          <textarea name="characters" maxLength={100000} />
        </label>
        <button>Сохранить замысел</button>
      </form>
      {seed.seeds.map((s) => (
        <p key={s.id}>
          Введено пользователем · версия {s.version}: {s.data.synopsis}
        </p>
      ))}
      <h4>Допущения</h4>
      {seed.assumptions.map((a) => (
        <form
          aria-label="Допущение"
          key={a.id + ':' + a.version}
          onSubmit={(e) => {
            e.preventDefault();
            const decision = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement).value;
            const d = new FormData(e.currentTarget);
            void run(async () => {
              await api(
                '/assumptions/' + a.id + '/decision',
                {
                  expectedVersion: a.version,
                  decision,
                  statement: String(d.get('statement')),
                  reason: 'User decision in seed editor',
                },
                a.version,
              );
              await refresh(canon.branchId ?? undefined);
            });
          }}
        >
          <p>
            {a.origin === 'ai' ? 'Предложение AI' : 'Введено пользователем'} · {a.source} · решение:{' '}
            {a.decision}
            {a.significant ? ' · Значимое' : ''}
          </p>
          <label>
            Текст допущения
            <textarea name="statement" defaultValue={a.statement} required />
          </label>
          <button value="changed">Изменить допущение</button>
          <button value="accepted">Принять допущение</button>
          <button value="rejected">Отклонить допущение</button>
        </form>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget);
          void run(async () => {
            const b = (await api('/canon/branches', { name: String(d.get('name')) })) as {
              id: string;
            };
            await refresh(b.id);
          });
        }}
      >
        <label>
          Название ветки канона
          <input name="name" defaultValue="Main" required />
        </label>
        <button>Создать ветку канона</button>
      </form>
      {canon.branches.length > 0 && (
        <label>
          Ветка канона
          <select
            value={canon.branchId ?? ''}
            onChange={(e) => void run(() => refresh(e.target.value))}
          >
            {canon.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {canon.branchId && (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              void run(async () => {
                await api('/canon/entities', {
                  branchId: canon.branchId,
                  kind: String(d.get('kind')),
                  label: String(d.get('label')),
                });
                await refresh(canon.branchId!);
              });
            }}
          >
            <label>
              Тип сущности
              <select name="kind">
                {['character', 'location', 'object', 'organization', 'rule'].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <label>
              Название сущности
              <input name="label" required />
            </label>
            <button>Добавить сущность</button>
          </form>
          <h4>Библия канона</h4>
          <ul>
            {canon.entities.map((e) => (
              <li key={e.id}>
                {e.label} · {e.kind} · версия {e.version}{' '}
                <button
                  onClick={() =>
                    void run(async () => setDetail(await api('/canon/versions/' + e.id)))
                  }
                >
                  Открыть версию {e.label}
                </button>
              </li>
            ))}
          </ul>
          <ul>
            {canon.facts.map((f) => (
              <li key={f.id}>
                {f.predicate}: {JSON.stringify(f.value)} · версия {f.version}
              </li>
            ))}
          </ul>
          <button
            onClick={() =>
              void run(async () => {
                await api('/canon/snapshots', { branchId: canon.branchId });
                await refresh(canon.branchId!);
              })
            }
          >
            Создать снимок предложений
          </button>
        </>
      )}
      {snapshots.map((s) => (
        <article key={s.id}>
          <h4>{s.kind === 'proposed' ? 'Снимок предложений' : 'Утверждённый канон'}</h4>
          <button onClick={() => setDetail(s.manifest)}>Открыть снимок {s.id}</button>
        </article>
      ))}
      {detail != null && <pre aria-label="Версия канона">{JSON.stringify(detail, null, 2)}</pre>}
    </section>
  );
}
