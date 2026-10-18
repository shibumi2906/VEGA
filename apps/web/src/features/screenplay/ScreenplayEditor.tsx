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
      setError('Не удалось прочитать локальный черновик. Импортируйте сохранённый JSON.');
    }
    const mounted = mountScreenplay(element.current!, initial, (doc) => {
      try {
        localStorage.setItem(key, serializeScreenplay(doc));
        setStatus('Сохранено в браузере');
      } catch {
        setError('Не удалось сохранить в браузере — экспортируйте JSON.');
      }
    });
    view.current = mounted;
    return () => {
      mounted.destroy();
      view.current = null;
    };
  }, [key]);
  return (
    <section aria-label="Редактор сценария">
      <h3>Сценарий — непрерывный режим</h3>
      <p role="status">{status}</p>
      <label>
        Тип блока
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
        Вариант реплики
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
        Имя пользовательского элемента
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
        Добавить двойной диалог
      </button>
      <p>Ctrl/⌘+Alt+1–6: заголовок, действие, персонаж, реплика, заметка, скрытая заметка.</p>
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
        Экспортировать JSON сценария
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
        Обычный экспорт
      </button>
      <label>
        JSON сценария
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
            setError(String(e));
          }
        }}
      >
        Импортировать JSON сценария
      </button>
      {error && <p role="alert">{error}</p>}
      <pre aria-label="Обычный экспорт">{exported}</pre>
    </section>
  );
}
