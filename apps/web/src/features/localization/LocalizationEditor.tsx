import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
import './localization.css';
import { useEffect, useState } from 'react';
import { localePolicy } from '@vega/i18n';
import { textRequest } from '../collaboration/TextWorkspace';
import { TranslationDiff } from '../versions/TranslationDiff';
interface Candidate {
  workId: string;
  branchId: string;
  nodeId: string;
  title: string;
  text: string;
  sourceId: string | null;
}
interface Target {
  id: string;
  locale: string;
  version: number;
  text: string;
  state: string;
  issues: string[];
  hash: string;
}
interface Document {
  source: { id: string; text: string; locale: string; segment_id: string };
  currentText: string | null;
  stale: boolean;
  targets: Target[];
  approvals: { target_id: string; kind: string }[];
}
export function LocalizationEditor({ projectId, csrf }: { projectId: string; csrf: string }) {
  const base = `/v1/projects/${projectId}/localization`,
    [items, setItems] = useState<Candidate[]>([]),
    [selected, setSelected] = useState(''),
    [doc, setDoc] = useState<Document | null>(null),
    [locale, setLocale] = useState('en'),
    [sourceLocale, setSourceLocale] = useState('ru'),
    [text, setText] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [memory, setMemory] = useState<Target[]>([]),
    [terms, setTerms] = useState('[]'),
    [glossaryVersion, setGlossaryVersion] = useState(0),
    [context, setContext] = useState(''),
    [gender, setGender] = useState(''),
    [character, setCharacter] = useState(''),
    [batchKey, setBatchKey] = useState(() => crypto.randomUUID());
  const [profile, setProfile] = useState({ widthMm: 160, heightMm: 240, fontSizePt: 12 }),
    [proof, setProof] = useState<{ id: string; ready: boolean; issues: string[] } | null>(null);
  const candidate = items.find((i) => i.nodeId === selected),
    target = doc?.targets.filter((t) => t.locale === locale).at(-1);
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try {
      await fn();
    } catch (e) {
      setMessage(operatorError(e));
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    setItems((await textRequest(base + '/candidates', csrf)).items);
  }
  async function open(id: string) {
    const next = (await textRequest(base + '/sources/' + id, csrf)) as Document;
    setDoc(next);
    setSourceLocale(next.source.locale);
    setText(next.targets.filter((t) => t.locale === locale).at(-1)?.text ?? '');
  }
  useEffect(() => {
    void run(refresh);
  }, [projectId, csrf]);
  useEffect(() => {
    setText(doc?.targets.filter((t) => t.locale === locale).at(-1)?.text ?? '');
    void run(async () => {
      const g = await textRequest(base + '/glossary/' + locale, csrf);
      setTerms(JSON.stringify(g.terms, null, 2));
      setGlossaryVersion(g.version);
      if (doc)
        setMemory(
          (await textRequest(base + '/sources/' + doc.source.id + '/memory?locale=' + locale, csrf))
            .items,
        );
    });
  }, [locale, doc?.source.id]);
  const codes = localePolicy.metadataCoverage;
  const previous = doc?.targets.filter((t) => t.locale === locale).at(-2);
  useEffect(() => setProof(null), [target?.id, profile]);
  return (
    <section
      className="localization-editor"
      data-testid="localization-editor"
      aria-label={ui('ui.60ce20aed8a1')}
    >
      <h2>{ui('ui.0bc15ba96788')}</h2>
      {previous && <TranslationDiff before={previous.text} after={text} />}
      <p role="status" aria-label={ui('ui.db309d180b8a')}>
        {message}
      </p>
      <fieldset disabled={busy}>
        <legend>{ui('ui.c9dfd377687c')}</legend>
        <button onClick={() => void run(refresh)}>{ui('ui.e2e38ae11feb')}</button>
        <label>
          {ui('ui.8f36b4907f59')}
          <select
            aria-label={ui('ui.8f36b4907f59')}
            value={selected}
            onChange={(e) => {
              setSelected(e.target.value);
              setDoc(null);
            }}
          >
            <option value="">{ui('ui.a5a22ca28d85')}</option>
            {items.map((i) => (
              <option key={i.nodeId} value={i.nodeId}>
                {i.title}: {i.text.slice(0, 70)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {ui('ui.a46ee9e4d79c')}
          <select
            aria-label={ui('ui.a46ee9e4d79c')}
            value={sourceLocale}
            onChange={(e) => setSourceLocale(e.target.value)}
          >
            {codes.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <button
          disabled={!candidate}
          onClick={() =>
            void run(async () => {
              if (candidate?.sourceId) await open(candidate.sourceId);
              else if (candidate) {
                const s = await textRequest(base + '/sources', csrf, {
                  workId: candidate.workId,
                  branchId: candidate.branchId,
                  nodeId: candidate.nodeId,
                  locale: sourceLocale,
                });
                await open(s.id);
              }
            })
          }
        >
          {ui('ui.f9d3b7613648')}
        </button>
        {doc && candidate && (
          <button
            onClick={() =>
              void run(async () => {
                const s = await textRequest(base + '/sources', csrf, {
                  workId: candidate.workId,
                  branchId: candidate.branchId,
                  nodeId: candidate.nodeId,
                  locale: sourceLocale,
                });
                await open(s.id);
                await refresh();
              })
            }
          >
            {ui('ui.3f5d4f25c01c')}
          </button>
        )}
      </fieldset>
      {doc && (
        <fieldset disabled={busy}>
          <legend>{ui('ui.0e981b9af8f4')}</legend>
          <p>{doc.stale ? 'Исходник изменён. Старые переводы сохранены.' : 'Исходник актуален.'}</p>
          <label>
            {ui('ui.cd23c01518f5')}
            <select
              aria-label={ui('ui.cd23c01518f5')}
              value={locale}
              onChange={(e) => setLocale(e.target.value)}
            >
              {codes.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))',
              gap: 16,
            }}
          >
            <div>
              <h3>{ui('ui.3d56a804c81e')}</h3>
              <p lang={doc.source.locale} dir="auto">
                {doc.source.text}
              </p>
              {doc.stale && (
                <>
                  <h3>{ui('ui.2606c0705c47')}</h3>
                  <p dir="auto">{doc.currentText ?? 'Узел удалён'}</p>
                </>
              )}
            </div>
            <label>
              {ui('ui.c581c83538fb')}
              <textarea
                aria-label={ui('ui.c581c83538fb')}
                lang={locale}
                dir="auto"
                rows={8}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </label>
          </div>
          <p>
            {target
              ? `Версия ${target.version} · ${target.state === 'machine' ? 'машинный черновик' : 'на проверке'}`
              : 'Перевода пока нет'}
          </p>
          <ul>
            {target?.issues.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
          <button
            onClick={() =>
              void run(async () => {
                await textRequest(base + '/sources/' + doc.source.id + '/targets', csrf, {
                  locale,
                  text,
                  expectedVersion: target?.version ?? 0,
                });
                await open(doc.source.id);
                setMessage(ui('ui.2a13c1ff0c00'));
              })
            }
          >
            {ui('ui.9fbbe33b7837')}
          </button>
          <button
            disabled={!target || doc.stale}
            onClick={() =>
              void run(async () => {
                await textRequest(base + '/sources/' + doc.source.id + '/approve', csrf, {
                  targetId: target!.id,
                  kind: 'text',
                  hash: target!.hash,
                });
                await open(doc.source.id);
                setMessage(ui('ui.353b6a73d6a6'));
              })
            }
          >
            {ui('ui.cdc0561c3cf9')}
          </button>
          <button
            disabled={!target || doc.stale || !proof?.ready}
            onClick={() =>
              void run(async () => {
                await textRequest(base + '/sources/' + doc.source.id + '/approve', csrf, {
                  targetId: target!.id,
                  kind: 'layout',
                  proofId: proof?.id,
                  hash: target!.hash,
                });
                await open(doc.source.id);
                setMessage(ui('ui.3de7511d4f3f'));
              })
            }
          >
            {ui('ui.bca9aa62a030')}
          </button>
          <h3>{ui('ui.4feeb4ac23fc')}</h3>
          <fieldset>
            <legend>{ui('ui.9e991ee293f9')}</legend>
            {(['widthMm', 'heightMm', 'fontSizePt'] as const).map((key) => (
              <label key={key}>
                {{ widthMm: 'Ширина, мм', heightMm: 'Высота, мм', fontSizePt: 'Кегль, пт' }[key]}
                <input
                  type="number"
                  value={profile[key]}
                  onChange={(e) => setProfile({ ...profile, [key]: Number(e.target.value) })}
                />
              </label>
            ))}
            <button
              disabled={!target}
              onClick={() =>
                void run(async () => {
                  setProof(
                    await textRequest(base + '/sources/' + doc.source.id + '/layout-check', csrf, {
                      targetId: target!.id,
                      ...profile,
                    }),
                  );
                })
              }
            >
              {ui('ui.5de92121bafd')}
            </button>
            {proof && <p>{proof.ready ? 'Глифы и размеры проверены' : proof.issues.join(', ')}</p>}
          </fieldset>
          {doc.targets
            .filter((t) => t.locale === locale)
            .map((t) => (
              <details key={t.id}>
                <summary>
                  {ui('ui.83c21cec4c45')}
                  {t.version}
                  {doc.approvals.some((a) => a.target_id === t.id && a.kind === 'text')
                    ? ' · текст утверждён'
                    : ''}
                  {doc.approvals.some((a) => a.target_id === t.id && a.kind === 'layout')
                    ? ' · макет утверждён'
                    : ''}
                </summary>
                <p lang={locale} dir="auto">
                  {t.text}
                </p>
                <p>{t.text === text ? 'Без изменений' : 'Есть отличия от правки'}</p>
              </details>
            ))}
          <h3>{ui('ui.f07f435800b5')}</h3>
          {memory.map((m) => (
            <button key={m.id} onClick={() => setText(m.text)}>
              {m.text.slice(0, 100)}
            </button>
          ))}
          <label>
            {ui('ui.4aa2aae51be7')}
            <textarea value={terms} onChange={(e) => setTerms(e.target.value)} />
          </label>
          <button
            onClick={() =>
              void run(async () => {
                const g = await textRequest(base + '/glossary/' + locale, csrf, {
                  terms: JSON.parse(terms),
                  expectedVersion: glossaryVersion,
                });
                setGlossaryVersion(g.version);
                setMessage(ui('ui.0918937ad6e9'));
              })
            }
          >
            {ui('ui.a85e20790aef')}
          </button>
          <details>
            <summary>{ui('ui.be7d359f02f7')}</summary>
            <p>{ui('ui.2b642041a46f')}</p>
            <label>
              {ui('ui.ec399d99497b')}
              <input value={context} onChange={(e) => setContext(e.target.value)} />
            </label>
            <label>
              {ui('ui.efa07a3f09f3')}
              <input value={gender} onChange={(e) => setGender(e.target.value)} />
            </label>
            <label>
              {ui('ui.3dd1cd10c9ad')}
              <input value={character} onChange={(e) => setCharacter(e.target.value)} />
            </label>
            <button
              disabled={doc.stale}
              onClick={() =>
                void run(async () => {
                  const b = await textRequest(base + '/sources/' + doc.source.id + '/batch', csrf, {
                    key: batchKey,
                    context,
                    gender,
                    character,
                  });
                  setMessage(
                    `Создано заданий: ${b.items.length}. Результаты доступны после выполнения worker.`,
                  );
                })
              }
            >
              {ui('ui.7888f2b103e6')}
            </button>
            <button onClick={() => setBatchKey(crypto.randomUUID())}>
              {ui('ui.4aba7ad9be2e')}
            </button>
            <button onClick={() => void run(() => open(doc.source.id))}>
              {ui('ui.1f812b70fa5c')}
            </button>
          </details>
        </fieldset>
      )}
    </section>
  );
}
