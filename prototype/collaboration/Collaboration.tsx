import { useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { schema } from 'prosemirror-schema-basic';
import { ySyncPlugin, yUndoPlugin, undo, redo, prosemirrorToYDoc } from 'y-prosemirror';
import { keymap } from 'prosemirror-keymap';
import { Authority } from './model.js';
import 'prosemirror-view/style/prosemirror.css';

export function Collaboration() {
  const left = useRef<HTMLDivElement>(null);
  const right = useRef<HTMLDivElement>(null);
  const controls = useRef<{ toggle(): void; move(): void; snapshot(): void } | null>(null);
  const [status, setStatus] = useState('Оба автора подключены');
  const [order, setOrder] = useState('scene-a, scene-b');
  useEffect(() => {
    if (!left.current || !right.current) return;
    const server = new Authority();
    const a = prosemirrorToYDoc(
      schema.nodeFromJSON({
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Хранители зажигают маяк.' }] },
        ],
      }),
    );
    const b = new Y.Doc();
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    server.accept('initial', 1, Y.encodeStateAsUpdate(a));
    let offline = false;
    let operation = 0;
    const publish = (source: Y.Doc, target: Y.Doc, update: Uint8Array, origin: unknown) => {
      if (origin === 'network' || offline) return;
      server.accept(`browser-${++operation}`, 1, update);
      Y.applyUpdate(
        target,
        Y.encodeStateAsUpdate(server.doc, Y.encodeStateVector(target)),
        'network',
      );
      setStatus(`Подтверждено операций: ${server.sequence}; автор ${source === a ? 'А' : 'Б'}`);
    };
    a.on('update', (update: Uint8Array, origin: unknown) => publish(a, b, update, origin));
    b.on('update', (update: Uint8Array, origin: unknown) => publish(b, a, update, origin));
    const views = [
      [left.current, a],
      [right.current, b],
    ].map(([element, doc]) => {
      const document = doc as Y.Doc;
      return new EditorView(element as HTMLDivElement, {
        state: EditorState.create({
          schema,
          plugins: [
            ySyncPlugin(document.getXmlFragment('prosemirror')),
            yUndoPlugin(),
            keymap({ 'Mod-z': undo, 'Mod-y': redo }),
          ],
        }),
        attributes: {
          role: 'textbox',
          'aria-label': document === a ? 'Текст автора А' : 'Текст автора Б',
          'aria-multiline': 'true',
        },
      });
    });
    controls.current = {
      toggle() {
        offline = !offline;
        if (!offline) {
          for (const doc of [a, b])
            server.accept(
              `reconnect-${++operation}`,
              1,
              Y.encodeStateAsUpdate(doc, Y.encodeStateVector(server.doc)),
            );
          for (const doc of [a, b])
            Y.applyUpdate(
              doc,
              Y.encodeStateAsUpdate(server.doc, Y.encodeStateVector(doc)),
              'network',
            );
        }
        setStatus(
          offline
            ? 'Соединение приостановлено; изменения локальны'
            : 'Соединение восстановлено; тексты синхронизированы',
        );
      },
      move() {
        server.move('scene-a', server.order[0] === 'scene-a' ? 1 : 0, server.sequence);
        setOrder(server.order.join(', '));
      },
      snapshot() {
        const snapshot = server.snapshot(server.sequence);
        setStatus(
          `Снимок подтверждённого состояния S=${snapshot.sequence}; неподтверждённый offline-текст не включён`,
        );
      },
    };
    return () => {
      controls.current = null;
      views.forEach((view) => view.destroy());
      a.destroy();
      b.destroy();
      server.doc.destroy();
    };
  }, []);
  return (
    <main style={{ padding: '2rem', maxWidth: '70rem', margin: 'auto' }}>
      <h1>Совместное редактирование</h1>
      <p>Локальный эксперимент ProseMirror/Yjs, без production-сервера и прав доступа.</p>
      <p>
        Порядок сцен: {order}. Комментарий «Уточнить сигнал» привязан к scene-a; перенос сцены
        сохраняет связь.
      </p>
      <h2>Автор А</h2>
      <div ref={left} style={{ border: '1px solid', padding: '1rem' }} />
      <h2>Автор Б</h2>
      <div ref={right} style={{ border: '1px solid', padding: '1rem' }} />
      <button onClick={() => controls.current?.toggle()}>
        Отключить / восстановить соединение
      </button>{' '}
      <button onClick={() => controls.current?.move()}>Перенести сцену</button>{' '}
      <button onClick={() => controls.current?.snapshot()}>Снимок по барьеру</button>
      <p role="status">{status}</p>
      <p>Ctrl+Z отменяет только собственное изменение.</p>
    </main>
  );
}
