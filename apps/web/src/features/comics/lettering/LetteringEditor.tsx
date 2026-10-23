import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
import { useState } from 'react';
interface ObjectText {
  id: string;
  panelId: string;
  kind: 'speech' | 'thought' | 'caption' | 'sfx';
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  order: number;
  path: string;
}
export interface TextLayer {
  id: string;
  language: string;
  direction: 'ltr' | 'rtl';
  adaptation: 'original' | 'explicit-rtl';
  objects: ObjectText[];
}
export function LetteringEditor({
  layers,
  panels,
  disabled,
  save,
}: {
  layers: TextLayer[];
  panels: { id: string; width: number; height: number }[];
  disabled: boolean;
  save: (layers: TextLayer[]) => Promise<void>;
}) {
  const [draft, setDraft] = useState(layers),
    [message, setMessage] = useState('');
  function change(fn: (d: TextLayer[]) => void) {
    const d = structuredClone(draft);
    fn(d);
    setDraft(d);
  }
  return (
    <fieldset disabled={disabled}>
      <legend>{ui('ui.5fcca3adeda8')}</legend>
      <p>{ui('ui.3727ddf41d38')}</p>
      <button
        onClick={() =>
          setDraft([
            ...draft,
            {
              id: crypto.randomUUID(),
              language: 'ru',
              direction: 'ltr',
              adaptation: 'original',
              objects: [],
            },
          ])
        }
      >
        {ui('ui.d4cde165a21e')}
      </button>
      {draft.map((l, i) => (
        <section key={l.id} aria-label={'Языковой слой ' + i}>
          <label>
            {ui('ui.5bd57038dbad')}
            <input
              value={l.language}
              onChange={(e) =>
                change((d) => {
                  d[i]!.language = e.target.value;
                })
              }
            />
          </label>
          <label>
            {ui('ui.2fbd361e2728')}
            <select
              value={l.direction}
              onChange={(e) =>
                change((d) => {
                  d[i]!.direction = e.target.value as 'ltr' | 'rtl';
                  d[i]!.adaptation = e.target.value === 'rtl' ? 'explicit-rtl' : 'original';
                })
              }
            >
              <option value="ltr">{ui('ui.a2b8af9571a5')}</option>
              <option value="rtl">{ui('ui.3e3cfb0519e0')}</option>
            </select>
          </label>
          <button
            disabled={!panels.length}
            onClick={() =>
              change((d) => {
                const p = panels[0]!;
                d[i]!.objects.push({
                  id: crypto.randomUUID(),
                  panelId: p.id,
                  kind: 'speech',
                  text: 'Текст',
                  x: 2,
                  y: 2,
                  width: p.width * 0.75,
                  height: p.height * 0.25,
                  fontSize: p.width / 25,
                  order: d[i]!.objects.filter((o) => o.panelId === p.id).length,
                  path: '',
                });
              })
            }
          >
            {ui('ui.8ef1322841a8')}
          </button>
          {l.objects.map((o, j) => (
            <fieldset key={o.id}>
              <legend>
                {ui('ui.51d11cd42bb1')}
                {j + 1}
              </legend>
              <label>
                {ui('ui.a119b7c93419')}
                <select
                  value={o.panelId}
                  onChange={(e) =>
                    change((d) => {
                      d[i]!.objects[j]!.panelId = e.target.value;
                    })
                  }
                >
                  {panels.map((p) => (
                    <option key={p.id}>{p.id}</option>
                  ))}
                </select>
              </label>
              <label>
                {ui('ui.d4a6795c199f')}
                <select
                  value={o.kind}
                  onChange={(e) =>
                    change((d) => {
                      d[i]!.objects[j]!.kind = e.target.value as ObjectText['kind'];
                    })
                  }
                >
                  {['speech', 'thought', 'caption', 'sfx'].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              <label>
                {ui('ui.3091aca226ef')}
                <textarea
                  dir={l.direction}
                  value={o.text}
                  onChange={(e) =>
                    change((d) => {
                      d[i]!.objects[j]!.text = e.target.value;
                    })
                  }
                />
              </label>
              {(['x', 'y', 'width', 'height', 'fontSize', 'order'] as const).map((k) => (
                <label key={k}>
                  {k}
                  <input
                    aria-label={'Lettering ' + k}
                    type="number"
                    value={o[k]}
                    onChange={(e) =>
                      change((d) => {
                        d[i]!.objects[j]![k] = +e.target.value;
                      })
                    }
                  />
                </label>
              ))}
              <label>
                {ui('ui.785c6cd61b69')}
                <input
                  value={o.path}
                  onChange={(e) =>
                    change((d) => {
                      d[i]!.objects[j]!.path = e.target.value;
                    })
                  }
                />
              </label>
              <button
                onClick={() =>
                  change((d) => {
                    d[i]!.objects.splice(j, 1);
                  })
                }
              >
                {ui('ui.73d344f34324')}
              </button>
            </fieldset>
          ))}
        </section>
      ))}
      <button
        onClick={() =>
          void save(draft)
            .then(() => setMessage(ui('ui.cf98f17c4de6')))
            .catch((e) => setMessage(operatorError(e)))
        }
      >
        {ui('ui.e54a399c0f46')}
      </button>
      <p aria-live="polite">{message}</p>
    </fieldset>
  );
}
