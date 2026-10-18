import { useState } from 'react';
import { screenplayOutline, firstAppearances, type TextNode } from '@vega/editor';
export function StructureViews({
  nodes,
  command,
  jump,
}: {
  nodes: TextNode[];
  command: (cmd: unknown) => Promise<void>;
  jump: (id: string) => void;
}) {
  const scenes = screenplayOutline(nodes),
    [mode, setMode] = useState('outline'),
    [sceneId, setSceneId] = useState(scenes[0]?.id ?? ''),
    [target, setTarget] = useState(''),
    [atId, setAtId] = useState(''),
    [heading, setHeading] = useState('INT. НОВАЯ СЦЕНА — ДЕНЬ');
  const selected = scenes.find((s) => s.id === sceneId);
  return (
    <section aria-label="Структура сценария">
      <h4>Структура, карточки и сюжетный таймлайн</h4>
      <label>
        Режим структуры
        <select value={mode} onChange={(e) => setMode(e.target.value)}>
          {['outline', 'cards', 'timeline', 'links'].map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </label>
      <div className={'screenplay-' + mode}>
        {scenes.map((s) => (
          <article key={s.id}>
            <button onClick={() => jump(s.id)}>
              {s.index + 1}. {s.heading}
            </button>
            <p>
              {s.blocks.length} блоков · {s.characters.join(', ')}
            </p>
            {mode === 'cards' && <p>{s.blocks.find((n) => n.data.type === 'action')?.text}</p>}
            {mode === 'timeline' && <p>Сюжетный порядок: {s.index + 1}</p>}
            {mode === 'links' &&
              s.blocks.map((n) => (
                <p key={n.id}>
                  <button onClick={() => jump(n.id)}>
                    {n.id} · {String(n.data.type)}
                  </button>
                </p>
              ))}
          </article>
        ))}
      </div>
      <label>
        Сцена
        <select value={sceneId} onChange={(e) => setSceneId(e.target.value)}>
          {scenes.map((s) => (
            <option key={s.id} value={s.id}>
              {s.heading}
            </option>
          ))}
        </select>
      </label>
      <label>
        Целевая сцена
        <select value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">В конец</option>
          {scenes
            .filter((s) => s.id !== sceneId)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.heading}
              </option>
            ))}
        </select>
      </label>
      <button
        onClick={() =>
          void command({ type: 'moveScene', nodeId: sceneId, beforeId: target || null })
        }
      >
        Перенести сцену
      </button>
      <button
        disabled={!target}
        onClick={() => void command({ type: 'mergeScene', nodeId: sceneId, sourceId: target })}
      >
        Объединить сцены
      </button>
      <label>
        Разделить перед блоком
        <select value={atId} onChange={(e) => setAtId(e.target.value)}>
          <option value="">Выберите блок</option>
          {selected?.blocks.slice(1).map((n) => (
            <option key={n.id} value={n.id}>
              {n.text?.slice(0, 50) || n.id}
            </option>
          ))}
        </select>
      </label>
      <label>
        Новый заголовок
        <input value={heading} onChange={(e) => setHeading(e.target.value)} />
      </label>
      <button
        disabled={!atId}
        onClick={() =>
          void command({
            type: 'splitScene',
            nodeId: sceneId,
            atId,
            newId: crypto.randomUUID(),
            heading,
          })
        }
      >
        Разделить сцену
      </button>
      <h5>Первое появление</h5>
      {[...firstAppearances(nodes)].map(([name, id]) => (
        <p key={name}>
          <button onClick={() => jump(id)}>{name}</button>
        </p>
      ))}
    </section>
  );
}
