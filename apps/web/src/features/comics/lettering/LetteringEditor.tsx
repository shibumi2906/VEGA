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
      <legend>Пузыри и языковые слои</legend>
      <p>Изображения общие. RTL адаптация задаётся явно; artwork не зеркалируется.</p>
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
        Добавить язык
      </button>
      {draft.map((l, i) => (
        <section key={l.id} aria-label={'Языковой слой ' + i}>
          <label>
            Язык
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
            Адаптация
            <select
              value={l.direction}
              onChange={(e) =>
                change((d) => {
                  d[i]!.direction = e.target.value as 'ltr' | 'rtl';
                  d[i]!.adaptation = e.target.value === 'rtl' ? 'explicit-rtl' : 'original';
                })
              }
            >
              <option value="ltr">LTR original</option>
              <option value="rtl">Явная RTL adaptation</option>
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
            Добавить пузырь
          </button>
          {l.objects.map((o, j) => (
            <fieldset key={o.id}>
              <legend>Текст {j + 1}</legend>
              <label>
                Панель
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
                Тип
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
                Текст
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
                SVG path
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
                Удалить текст
              </button>
            </fieldset>
          ))}
        </section>
      ))}
      <button
        onClick={() =>
          void save(draft)
            .then(() => setMessage('Языковые слои сохранены'))
            .catch((e) => setMessage(String(e)))
        }
      >
        Сохранить lettering
      </button>
      <p aria-live="polite">{message}</p>
    </fieldset>
  );
}
