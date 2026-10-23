import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
import { useEffect, useRef, useState } from 'react';
import {
  screenplayBlock,
  screenplayBlockTypes,
  parseScreenplay,
  serializeScreenplay,
  exportScreenplayText,
  type ScreenplayDocument,
  type ScreenplayBlockType,
} from '@vega/domain/screenplay';
import {
  mountScreenplay,
  toProseMirror,
  changeBlockType,
  insertDualDialogue,
  setExtension,
  setCustomName,
} from '@vega/editor';
import type { EditorView } from 'prosemirror-view';
import './screenplay.css';
export function ScreenplayEditor({ projectId }: { projectId: string }) {
  const element = useRef<HTMLDivElement>(null),
    view = useRef<EditorView | null>(null);
  const [status, setStatus] = useState('Черновик в этом браузере'),
    [raw, setRaw] = useState(''),
    [error, setError] = useState(''),
    [exported, setExported] = useState('');
  const key = 'vega-screenplay:' + projectId;
  useEffect(() => {
    let initial: ScreenplayDocument = {
      schemaVersion: 1,
      type: 'doc',
      content: [screenplayBlock('action', '')],
    };
    try {
      const saved = localStorage.getItem(key);
      if (saved) initial = parseScreenplay(saved);
    } catch {
      setError(ui('ui.c220906f1a2a'));
    }
    const mounted = mountScreenplay(element.current!, initial, (doc) => {
      try {
        localStorage.setItem(key, serializeScreenplay(doc));
        setStatus('Сохранено в браузере');
      } catch {
        setError(ui('ui.53eb14941565'));
      }
    });
    view.current = mounted;
    return () => {
      mounted.destroy();
      view.current = null;
    };
  }, [key]);
  return (
    <section aria-label={ui('ui.9c36ddc97e36')}>
      <h3>{ui('ui.2cf7b5c56438')}</h3>
      <p role="status">{status}</p>
      <label>
        {ui('ui.629cca7265da')}
        <select
          defaultValue="action"
          onChange={(e) => {
            const v = view.current;
            if (v) {
              changeBlockType(e.target.value as ScreenplayBlockType)(v.state, (tr) =>
                v.dispatch(tr),
              );
              v.focus();
            }
          }}
        >
          {screenplayBlockTypes
            .filter((t) => !['dual_dialogue', 'dialogue_group'].includes(t))
            .map((t) => (
              <option key={t}>{t}</option>
            ))}
        </select>
      </label>
      <label>
        {ui('ui.f05c9e8ead08')}
        <select
          defaultValue="none"
          onChange={(e) => {
            if (view.current) {
              setExtension(view.current, e.target.value);
              view.current.focus();
            }
          }}
        >
          {['none', 'V.O.', 'O.S.', "CONT'D"].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <label>
        {ui('ui.d269f3d07176')}
        <input
          maxLength={100}
          onChange={(e) => {
            if (view.current) setCustomName(view.current, e.target.value);
          }}
        />
      </label>
      <button
        onClick={() => {
          if (view.current) insertDualDialogue(view.current);
        }}
      >
        {ui('ui.05bd83691819')}
      </button>
      <p>{ui('ui.533cbe2976bc')}</p>
      <div ref={element} className="screenplay-continuous" />
      <button
        onClick={() => {
          if (view.current) {
            const doc = {
              schemaVersion: 1,
              ...view.current.state.doc.toJSON(),
            } as ScreenplayDocument;
            setRaw(serializeScreenplay(doc));
          }
        }}
      >
        {ui('ui.2f12bdab772a')}
      </button>
      <button
        onClick={() => {
          if (view.current)
            setExported(
              exportScreenplayText({
                schemaVersion: 1,
                ...view.current.state.doc.toJSON(),
              } as ScreenplayDocument),
            );
        }}
      >
        {ui('ui.8582b1822f87')}
      </button>
      <label>
        {ui('ui.c3812f09dd80')}
        <textarea value={raw} onChange={(e) => setRaw(e.target.value)} />
      </label>
      <button
        onClick={() => {
          try {
            const doc = parseScreenplay(raw),
              v = view.current;
            if (v) {
              const replacement = toProseMirror(doc);
              const tr = v.state.tr.replaceWith(0, v.state.doc.content.size, replacement.content);
              v.dispatch(tr);
              setError('');
            }
          } catch (e) {
            setError(operatorError(e));
          }
        }}
      >
        {ui('ui.c50f57113040')}
      </button>
      {error && <p role="alert">{error}</p>}
      <pre aria-label={ui('ui.8582b1822f87')}>{exported}</pre>
    </section>
  );
}
