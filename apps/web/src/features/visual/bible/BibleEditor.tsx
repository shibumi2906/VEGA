import { useEffect, useState } from 'react';
import { textRequest } from '../../collaboration/TextWorkspace';
import { AssetPreview } from '../AssetPreview';
interface Bible {
  schemaVersion: 1;
  title: string;
  style: string;
  palette: string[];
  forbidden: string[];
  characters: { id: string; name: string; traits: string[]; forbidden: string[] }[];
  boards: {
    id: string;
    title: string;
    refs: {
      assetVersionId: string;
      licenseVersionId: string | null;
      role: 'style' | 'character' | 'space';
      alt: string;
    }[];
  }[];
  canonSnapshotId: string | null;
}
const fresh = (): Bible => ({
  schemaVersion: 1,
  title: 'Визуальная библия',
  style: 'Original',
  palette: ['#244B75'],
  forbidden: [],
  characters: [],
  boards: [{ id: crypto.randomUUID(), title: 'Референсы', refs: [] }],
  canonSnapshotId: null,
});
export function BibleEditor({ projectId, csrf }: { projectId: string; csrf: string }) {
  const [savedDocument, setSavedDocument] = useState('');
  const [comparisonRights, setComparisonRights] = useState<string[]>([]);
  const [resources, setResources] = useState<{ versionId: string; uploadId: string }[]>([]);
  const base = `/v1/projects/${projectId}/visual/bibles`,
    [doc, setDoc] = useState<Bible>(fresh),
    [version, setVersion] = useState(0),
    [bibleId, setBibleId] = useState(''),
    [id, setId] = useState(''),
    [hash, setHash] = useState(''),
    [items, setItems] = useState<{ id: string; title: string; version: number }[]>([]),
    [message, setMessage] = useState(''),
    [comparison, setComparison] = useState<Bible | null>(null);
  const [ref, setRef] = useState(''),
    [license, setLicense] = useState('');
  async function refresh() {
    setItems((await textRequest(base, csrf)).items);
    setResources((await textRequest('/v1/resources?projectId=' + projectId, csrf)).items);
  }
  useEffect(() => {
    void refresh().catch((e) => setMessage(String(e)));
  }, [projectId, csrf]);
  async function run(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      setMessage(String(e));
    }
  }
  async function load(key: string, compare = false) {
    const r = await textRequest(base + '/' + key, csrf);
    if (compare) {
      setComparison(r.document);
      setComparisonRights(r.blockers.map((b: { code: string }) => b.code));
      return;
    }
    setDoc(r.document);
    setSavedDocument(JSON.stringify(r.document));
    setId(r.id);
    setBibleId(r.bible_id);
    setVersion(r.version);
    setHash(r.canonical_hash);
    setMessage(r.blockers.map((b: { code: string }) => b.code).join(', ') || 'Права проверены');
  }
  return (
    <section aria-label="Визуальная библия">
      <h2>Визуальная библия и boards</h2>
      <p>Референс стиля не является разрешением копирования. Лицензия проверяется отдельно.</p>
      <select
        aria-label="Версия визуальной библии"
        value={id}
        onChange={(e) => void run(() => load(e.target.value))}
      >
        <option value="">Новая библия</option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.title} v{i.version}
          </option>
        ))}
      </select>
      <button
        onClick={() => {
          setDoc(fresh());
          setId('');
          setBibleId('');
          setVersion(0);
        }}
      >
        Новая библия
      </button>
      <label>
        Название
        <input value={doc.title} onChange={(e) => setDoc({ ...doc, title: e.target.value })} />
      </label>
      <label>
        Описание стиля
        <textarea
          aria-label="Описание стиля"
          value={doc.style}
          onChange={(e) => setDoc({ ...doc, style: e.target.value })}
        />
      </label>
      <label>
        Палитра через запятую
        <input
          value={doc.palette.join(',')}
          onChange={(e) => setDoc({ ...doc, palette: e.target.value.split(',') })}
        />
      </label>
      <label>
        Запрещённые элементы
        <textarea
          value={doc.forbidden.join('\n')}
          onChange={(e) =>
            setDoc({ ...doc, forbidden: e.target.value.split('\n').filter(Boolean) })
          }
        />
      </label>
      {doc.characters.map((c, i) => (
        <fieldset key={c.id}>
          <legend>Персонаж</legend>
          <input
            aria-label="Имя персонажа"
            value={c.name}
            onChange={(e) =>
              setDoc({
                ...doc,
                characters: doc.characters.map((x, j) =>
                  j === i ? { ...x, name: e.target.value } : x,
                ),
              })
            }
          />
          <textarea
            aria-label="Черты персонажа"
            value={c.traits.join('\n')}
            onChange={(e) =>
              setDoc({
                ...doc,
                characters: doc.characters.map((x, j) =>
                  j === i ? { ...x, traits: e.target.value.split('\n').filter(Boolean) } : x,
                ),
              })
            }
          />
        </fieldset>
      ))}
      <button
        onClick={() =>
          setDoc({
            ...doc,
            characters: [
              ...doc.characters,
              { id: crypto.randomUUID(), name: 'Character', traits: [], forbidden: [] },
            ],
          })
        }
      >
        Добавить персонажа
      </button>
      <label>
        Asset version ref
        <input value={ref} onChange={(e) => setRef(e.target.value)} />
      </label>
      <label>
        License version ref
        <input value={license} onChange={(e) => setLicense(e.target.value)} />
      </label>
      <button
        onClick={() =>
          setDoc({
            ...doc,
            boards: doc.boards.map((b, i) =>
              i === 0
                ? {
                    ...b,
                    refs: [
                      ...b.refs,
                      {
                        assetVersionId: ref,
                        licenseVersionId: license || null,
                        role: 'style',
                        alt: 'Style reference',
                      },
                    ],
                  }
                : b,
            ),
          })
        }
      >
        Добавить ref на board
      </button>
      {doc.boards.map((b) => (
        <fieldset key={b.id}>
          <legend>{b.title}</legend>
          {b.refs.map((r, i) => {
            const asset = resources.find((a) => a.versionId === r.assetVersionId);
            return asset ? (
              <AssetPreview key={'preview-' + i} uploadId={asset.uploadId} alt={r.alt} />
            ) : null;
          })}
          {b.refs.map((r, i) => (
            <p key={i}>
              {r.alt}: {r.assetVersionId}
              <button
                onClick={() =>
                  setDoc({
                    ...doc,
                    boards: doc.boards.map((x) =>
                      x.id === b.id ? { ...x, refs: x.refs.filter((_, j) => i !== j) } : x,
                    ),
                  })
                }
              >
                Убрать ref
              </button>
            </p>
          ))}
        </fieldset>
      ))}
      <button
        onClick={() =>
          void run(async () => {
            const r = await textRequest(base, csrf, {
              document: doc,
              expectedVersion: version,
              ...(bibleId ? { bibleId } : {}),
            });
            await refresh();
            await load(r.id);
          })
        }
      >
        Сохранить новую версию стиля
      </button>
      {id && (
        <button
          disabled={JSON.stringify(doc) !== savedDocument}
          onClick={() =>
            void run(async () => {
              await textRequest(base + '/' + id + '/approve', csrf, { hash });
              setMessage('Точная версия утверждена');
            })
          }
        >
          Утвердить refs и стиль
        </button>
      )}
      <select
        aria-label="Сравнить вариант библии"
        value=""
        onChange={(e) => void run(() => load(e.target.value, true))}
      >
        <option value="">Сравнить с версией</option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.title} v{i.version}
          </option>
        ))}
      </select>
      {comparison && (
        <aside aria-label="Сравнение стиля">
          {!!comparisonRights.length && (
            <p>Права сравниваемого варианта: {comparisonRights.join(', ')}</p>
          )}
          {comparison.boards
            .flatMap((b) => b.refs)
            .map((r, i) => {
              const asset = resources.find((a) => a.versionId === r.assetVersionId);
              return asset ? (
                <AssetPreview key={i} uploadId={asset.uploadId} alt={'Сравнение: ' + r.alt} />
              ) : null;
            })}
          <p>{comparison.style}</p>
          <p>{comparison.palette.join(', ')}</p>
          <p>
            {comparison.boards
              .flatMap((b) => b.refs)
              .map((r) => r.alt)
              .join(', ')}
          </p>
        </aside>
      )}
      <p role="status">{message}</p>
    </section>
  );
}
