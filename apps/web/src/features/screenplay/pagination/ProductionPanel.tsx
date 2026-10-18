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
    void refresh().catch((e) => setError(String(e)));
  }, [scope.workId]);
  return (
    <section aria-label="Производственные редакции">
      <h4>Производственные номера и наборы редакций</h4>
      <label>
        Название набора
        <input value={label} onChange={(e) => setLabel(e.target.value)} />
      </label>
      <label>
        Дата набора
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <label>
        Цвет набора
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
              setError(String(e));
            }
          })()
        }
      >
        Закрепить сохранённую редакцию
      </button>
      <label>
        Набор редакций
        <select value={selected} onChange={(e) => setSelected(e.target.value)}>
          <option value="">Выберите</option>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.label} · {i.revision_date} · {i.color}
            </option>
          ))}
        </select>
      </label>
      {profile && (
        <>
          <p>Точная редакция: {profile.revision_id}. Цвет и номера не меняют содержание.</p>
          <ol>
            {[
              ...lockLabels(
                sceneGroups(nodes).map((s) => s.id),
                profile.baseline.scenes,
              ),
            ].map(([id, number]) => (
              <li key={id}>
                <button onClick={() => jump(id, 0)}>Сцена {number}</button>
              </li>
            ))}
          </ol>
          <p>Содержательно изменённые блоки: {contentChanges(nodes, profile.baseline).length}</p>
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
