import { ui } from '@vega/i18n';
import { useState } from 'react';
import { paginateScreenplay, screenplayProfile, type ScriptPage } from '@vega/rendering';
import type { TextNode } from '@vega/editor';
import './pages.css';
export function PageView({
  nodes,
  jump,
  pages: locked,
}: {
  nodes: TextNode[];
  jump: (nodeId: string, offset: number) => void;
  pages?: ScriptPage[];
}) {
  const [visible, setVisible] = useState(false),
    pages = locked ?? paginateScreenplay(nodes);
  return (
    <section aria-label={ui('ui.8e34bd2f0ad5')}>
      <button onClick={() => setVisible((v) => !v)}>
        {visible ? 'Скрыть страницы' : 'Показать страницы'}
      </button>
      <p>
        {ui('ui.30e5aa68aa0a')}
        {screenplayProfile.id} · {pages.length}
        {ui('ui.e3f20e0ab820')}
      </p>
      {visible && (
        <div className="screenplay-pages">
          {pages.map((p) => (
            <article className="script-page" key={p.label} aria-label={'Страница ' + p.label}>
              <header>{p.label}</header>
              {p.lines.map((line) => (
                <div
                  key={line.key}
                  className="script-line"
                  style={{ paddingLeft: line.indent * 7.2 + 'pt' }}
                >
                  <button
                    onClick={() => jump(line.nodeId, line.from)}
                    aria-label={'К блоку ' + line.nodeId + ' позиция ' + line.from}
                  >
                    {Array.from(line.text.replace(/[\n\f]/g, '')).map((char, i) => (
                      <span
                        key={i}
                        className="script-cell"
                        style={char === '\t' ? { width: '28.8pt' } : {}}
                      >
                        {char === '\t' ? ' ' : char}
                      </span>
                    ))}
                  </button>
                </div>
              ))}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
