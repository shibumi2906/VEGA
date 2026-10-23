import { ui } from '@vega/i18n';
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
    <section aria-label={ui('ui.8698906576a8')}>
      <h4>{ui('ui.332e853ddbe8')}</h4>
      <label>
        {ui('ui.6646832a5597')}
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
              {s.blocks.length}
              {ui('ui.4477845d63ce')}
              {s.characters.join(', ')}
            </p>
            {mode === 'cards' && <p>{s.blocks.find((n) => n.data.type === 'action')?.text}</p>}
            {mode === 'timeline' && (
              <p>
                {ui('ui.9c4216c1d715')}
                {s.index + 1}
              </p>
            )}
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
        {ui('ui.48bc678152e8')}
        <select value={sceneId} onChange={(e) => setSceneId(e.target.value)}>
          {scenes.map((s) => (
            <option key={s.id} value={s.id}>
              {s.heading}
            </option>
          ))}
        </select>
      </label>
      <label>
        {ui('ui.b8b836f4ad3a')}
        <select value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">{ui('ui.64531cb1d534')}</option>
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
        {ui('ui.1966c9c89eba')}
      </button>
      <button
        disabled={!target}
        onClick={() => void command({ type: 'mergeScene', nodeId: sceneId, sourceId: target })}
      >
        {ui('ui.7eb937f6bc37')}
      </button>
      <label>
        {ui('ui.5aa6368c0335')}
        <select value={atId} onChange={(e) => setAtId(e.target.value)}>
          <option value="">{ui('ui.382557286a58')}</option>
          {selected?.blocks.slice(1).map((n) => (
            <option key={n.id} value={n.id}>
              {n.text?.slice(0, 50) || n.id}
            </option>
          ))}
        </select>
      </label>
      <label>
        {ui('ui.d38deb802163')}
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
        {ui('ui.a4709b18d801')}
      </button>
      <h5>{ui('ui.df7d15a37756')}</h5>
      {[...firstAppearances(nodes)].map(([name, id]) => (
        <p key={name}>
          <button onClick={() => jump(id)}>{name}</button>
        </p>
      ))}
    </section>
  );
}
