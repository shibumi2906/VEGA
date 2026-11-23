import { NativeRefinementPanel } from '../../projects/NativeRefinementPanel';
import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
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
    void refresh().catch((e) => setMessage(operatorError(e)));
  }, [projectId, csrf]);
  async function run(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      setMessage(operatorError(e));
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
    setMessage(r.blockers.map((b: { code: string }) => b.code).join(', ') || ui('ui.147994ffb32a'));
  }
  return (
    <section aria-label={ui('ui.8f556a576106')}>
      <h2>{ui('ui.2151a0d652b2')}</h2>
      <p>{ui('ui.28c6daf519ed')}</p>
      <select
        aria-label={ui('ui.0d39daedf2d5')}
        value={id}
        onChange={(e) => void run(() => load(e.target.value))}
      >
        <option value="">{ui('ui.997ad6c2783d')}</option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.title}
            {ui('ui.e40f814f7ee9')}
            {i.version}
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
        {ui('ui.997ad6c2783d')}
      </button>
      <label>
        {ui('ui.0918b4ba9268')}
        <input value={doc.title} onChange={(e) => setDoc({ ...doc, title: e.target.value })} />
      </label>
      <label>
        {ui('ui.0c5f83452ad4')}
        <textarea
          aria-label={ui('ui.0c5f83452ad4')}
          value={doc.style}
          onChange={(e) => setDoc({ ...doc, style: e.target.value })}
        />
      </label>
      <label>
        {ui('ui.2e3f10f5367e')}
        <input
          value={doc.palette.join(',')}
          onChange={(e) => setDoc({ ...doc, palette: e.target.value.split(',') })}
        />
      </label>
      <label>
        {ui('ui.b5a68ea27a75')}
        <textarea
          value={doc.forbidden.join('\n')}
          onChange={(e) =>
            setDoc({ ...doc, forbidden: e.target.value.split('\n').filter(Boolean) })
          }
        />
      </label>
      {doc.characters.map((c, i) => (
        <fieldset key={c.id}>
          <legend>{ui('ui.3dd1cd10c9ad')}</legend>
          <input
            aria-label={ui('ui.71e6a7282ac5')}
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
            aria-label={ui('ui.bac02ae62ca3')}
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
        {ui('ui.93c7d9672bec')}
      </button>
      <label>
        {ui('ui.fa060866b37f')}
        <input value={ref} onChange={(e) => setRef(e.target.value)} />
      </label>
      <label>
        {ui('ui.3feda0be10a5')}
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
        {ui('ui.6a943f5dce1f')}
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
                {ui('ui.8723dc2e4a26')}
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
        {ui('ui.7076deeeaac9')}
      </button>
      {id && (
        <button
          disabled={JSON.stringify(doc) !== savedDocument}
          onClick={() =>
            void run(async () => {
              await textRequest(base + '/' + id + '/approve', csrf, { hash });
              setMessage(ui('ui.2405e6bbe177'));
            })
          }
        >
          {ui('ui.5ed1c1564e52')}
        </button>
      )}
      <select
        aria-label={ui('ui.7d54ea876551')}
        value=""
        onChange={(e) => void run(() => load(e.target.value, true))}
      >
        <option value="">{ui('ui.1c3d47740693')}</option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.title}
            {ui('ui.e40f814f7ee9')}
            {i.version}
          </option>
        ))}
      </select>
      {comparison && (
        <aside aria-label={ui('ui.17b2ebe36229')}>
          {!!comparisonRights.length && (
            <p>
              {ui('ui.13c3ccb38e2d')}
              {comparisonRights.join(', ')}
            </p>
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
      {id && (
        <NativeRefinementPanel
          key={bibleId}
          projectId={projectId}
          csrf={csrf}
          sourceRef={{ kind: 'bible', id }}
          currentDocument={doc}
          onSaved={async (ref) => {
            await load(ref.id);
            await refresh();
          }}
        />
      )}
    </section>
  );
}
