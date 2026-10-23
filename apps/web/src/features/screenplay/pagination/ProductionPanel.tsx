import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
import { useEffect, useState } from 'react';
import { contentChanges, lockedPages, lockLabels, type ProductionBaseline } from '@vega/rendering';
import { sceneGroups } from '@vega/domain/screenplay';
import type { TextNode } from '@vega/editor';
import { textBase, textRequest, type TextScope } from '../../collaboration/TextWorkspace';
import { PageView } from './PageView';
export function ProductionPanel({
  scope,
  csrf,
  nodes,
  jump,
}: {
  scope: TextScope;
  csrf: string;
  nodes: TextNode[];
  jump: (id: string, offset: number) => void;
}) {
  const [items, setItems] = useState<
      {
        id: string;
        label: string;
        revision_date: string;
        color: string;
        baseline: ProductionBaseline;
        revision_id: string;
      }[]
    >([]),
    [selected, setSelected] = useState(''),
    [label, setLabel] = useState('Production baseline'),
    [date, setDate] = useState(new Date().toISOString().slice(0, 10)),
    [color, setColor] = useState('white'),
    [error, setError] = useState('');
  const path = textBase(scope) + '/production',
    refresh = async () => setItems((await textRequest(path, csrf)).items),
    profile = items.find((i) => i.id === selected);
  useEffect(() => {
    void refresh().catch((e) => setError(operatorError(e)));
  }, [scope.workId]);
  return (
    <section aria-label={ui('ui.b34080287771')}>
      <h4>{ui('ui.5a2e7a2f5e8b')}</h4>
      <label>
        {ui('ui.c9eb348f52b2')}
        <input value={label} onChange={(e) => setLabel(e.target.value)} />
      </label>
      <label>
        {ui('ui.73cb8a657c04')}
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <label>
        {ui('ui.594401ab2437')}
        <select value={color} onChange={(e) => setColor(e.target.value)}>
          {['white', 'blue', 'pink', 'yellow', 'green'].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <button
        onClick={() =>
          void (async () => {
            try {
              const head = await textRequest(textBase(scope) + '/head', csrf);
              const result = await textRequest(path, csrf, {
                revisionId: head.head,
                label,
                date,
                color,
              });
              await refresh();
              setSelected(result.id);
            } catch (e) {
              setError(operatorError(e));
            }
          })()
        }
      >
        {ui('ui.f1cdb94c517f')}
      </button>
      <label>
        {ui('ui.3f5fdcde5d49')}
        <select value={selected} onChange={(e) => setSelected(e.target.value)}>
          <option value="">{ui('ui.6a323db2ae5b')}</option>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.label} · {i.revision_date} · {i.color}
            </option>
          ))}
        </select>
      </label>
      {profile && (
        <>
          <p>
            {ui('ui.bce6ca074759')}
            {profile.revision_id}
            {ui('ui.c5acf2d8a072')}
          </p>
          <ol>
            {[
              ...lockLabels(
                sceneGroups(nodes).map((s) => s.id),
                profile.baseline.scenes,
              ),
            ].map(([id, number]) => (
              <li key={id}>
                <button onClick={() => jump(id, 0)}>
                  {ui('ui.8905457d453b')}
                  {number}
                </button>
              </li>
            ))}
          </ol>
          <p>
            {ui('ui.f886cc51133f')}
            {contentChanges(nodes, profile.baseline).length}
          </p>
          <ul>
            {contentChanges(nodes, profile.baseline).map((id) => (
              <li key={id} style={{ borderLeft: '4px solid ' + profile.color }}>
                * {id}
              </li>
            ))}
          </ul>
          <PageView nodes={nodes} pages={lockedPages(nodes, profile.baseline)} jump={jump} />
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
