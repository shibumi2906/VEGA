import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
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
      setError(operatorError(e));
    }
  }
  useEffect(() => {
    void run(() => refresh());
  }, [projectId]);
  return (
    <section aria-label={ui('ui.780d1ef04080')}>
      <h3>{ui('ui.780d1ef04080')}</h3>
      <button onClick={() => void run(() => refresh(canon.branchId ?? undefined))}>
        {ui('ui.64f3da9008b4')}
      </button>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <form
        aria-label={ui('ui.cfa2d35671ef')}
        onSubmit={(e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget);
          void run(async () => {
            await api('/seed', {
              synopsis: String(d.get('synopsis')),
              ...(d.get('world') ? { world: String(d.get('world')) } : {}),
              ...(d.get('characters') ? { characters: String(d.get('characters')) } : {}),
            });
            setMessage(ui('ui.313d93b72e3a'));
            await refresh(canon.branchId ?? undefined);
          });
        }}
      >
        <label>
          {ui('ui.db270cc13529')}
          <textarea name="synopsis" required maxLength={100000} />
        </label>
        <label>
          {ui('ui.6b94b79a43c7')}
          <textarea name="world" maxLength={100000} />
        </label>
        <label>
          {ui('ui.06f152c734c9')}
          <textarea name="characters" maxLength={100000} />
        </label>
        <button>{ui('ui.034d75e8b5d8')}</button>
      </form>
      {seed.seeds.map((s) => (
        <p key={s.id}>
          {ui('ui.5048a47b5680')}
          {s.version}: {s.data.synopsis}
        </p>
      ))}
      <h4>{ui('ui.b214e9d46c18')}</h4>
      {seed.assumptions.map((a) => (
        <form
          aria-label={ui('ui.4897bfe018fb')}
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
            {a.origin === 'ai' ? 'Предложение AI' : 'Введено пользователем'} · {a.source}
            {ui('ui.18e7a8209ed6')} {a.decision}
            {a.significant ? ' · Значимое' : ''}
          </p>
          <label>
            {ui('ui.bc95c79c8695')}
            <textarea name="statement" defaultValue={a.statement} required />
          </label>
          <button value="changed">{ui('ui.5d7617be8eac')}</button>
          <button value="accepted">{ui('ui.ff53d93b0952')}</button>
          <button value="rejected">{ui('ui.822e2673a391')}</button>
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
          {ui('ui.0678d341ff85')}
          <input name="name" defaultValue="Main" required />
        </label>
        <button>{ui('ui.af3130fe42af')}</button>
      </form>
      {canon.branches.length > 0 && (
        <label>
          {ui('ui.dc5a24bb9206')}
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
              {ui('ui.12eda2071572')}
              <select name="kind">
                {['character', 'location', 'object', 'organization', 'rule'].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <label>
              {ui('ui.4233b1145d9c')}
              <input name="label" required />
            </label>
            <button>{ui('ui.ce938a1e6c63')}</button>
          </form>
          <h4>{ui('ui.bcfe2e70fc19')}</h4>
          <ul>
            {canon.entities.map((e) => (
              <li key={e.id}>
                {e.label} · {e.kind}
                {ui('ui.aaca4567c964')}
                {e.version}{' '}
                <button
                  onClick={() =>
                    void run(async () => setDetail(await api('/canon/versions/' + e.id)))
                  }
                >
                  {ui('ui.5f823ea238fd')}
                  {e.label}
                </button>
              </li>
            ))}
          </ul>
          <ul>
            {canon.facts.map((f) => (
              <li key={f.id}>
                {f.predicate}: {JSON.stringify(f.value)}
                {ui('ui.aaca4567c964')}
                {f.version}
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
            {ui('ui.fdf2b900bda1')}
          </button>
        </>
      )}
      {snapshots.map((s) => (
        <article key={s.id}>
          <h4>{s.kind === 'proposed' ? 'Снимок предложений' : 'Утверждённый канон'}</h4>
          <button onClick={() => setDetail(s.manifest)}>
            {ui('ui.00487f60a9ea')}
            {s.id}
          </button>
        </article>
      ))}
      {detail != null && (
        <pre aria-label={ui('ui.3c0d1a3095e5')}>{JSON.stringify(detail, null, 2)}</pre>
      )}
    </section>
  );
}
