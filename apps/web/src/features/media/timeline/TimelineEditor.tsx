import { useState, useEffect } from 'react';
import type { MediaTimeline, MediaTrack } from '@vega/domain';
import { textRequest } from '../../collaboration/TextWorkspace';
import { StudioExports } from '../../jobs/StudioExports';
export function TimelineEditor({ projectId, csrf }: { projectId: string; csrf: string }) {
  const base = `/v1/projects/${projectId}/media`,
    [items, setItems] = useState<{ id: string; title: string; version: number }[]>([]),
    [row, setRow] = useState<{ id: string; document_id: string; version: number } | null>(null),
    [draft, setDraft] = useState<MediaTimeline>({
      schemaVersion: 1,
      title: 'Animatic',
      storyboardRevisionId: null,
      fps: { numerator: 24, denominator: 1 },
      durationFrames: 48,
      tracks: [],
      markers: [],
      notes: '',
    }),
    [token, setToken] = useState(''),
    [source, setSource] = useState(''),
    [message, setMessage] = useState('');
  async function run(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      setMessage(String(e));
    }
  }
  async function refresh() {
    setItems((await textRequest(base + '/timelines', csrf)).items);
  }
  useEffect(() => {
    void run(refresh);
  }, [projectId, csrf]);
  useEffect(() => {
    if (!row || !token) return;
    const timer = setInterval(
      () =>
        void run(async () => {
          await textRequest(base + '/timelines/' + row.id + '/lock', csrf, {
            action: 'renew',
            token,
          });
        }),
      10000,
    );
    return () => clearInterval(timer);
  }, [row?.id, token, csrf, base]);
  function change(fn: (d: MediaTimeline) => void) {
    const d = structuredClone(draft);
    fn(d);
    setDraft(d);
  }
  return (
    <section className="vega-studio" aria-label="Медиатаймлайн">
      <h2>Аниматик и звуковые дорожки</h2>
      {row && (
        <StudioExports
          base={base + '/timelines'}
          sourceId={row.id}
          csrf={csrf}
          formats={['mp4', 'vtt', 'srt', 'json']}
        />
      )}
      <label>
        Original media asset version ID
        <input value={source} onChange={(e) => setSource(e.target.value)} />
      </label>
      <button
        onClick={() =>
          void run(async () =>
            setMessage(
              JSON.stringify(
                await textRequest(base + '/sources', csrf, { assetVersionId: source }),
              ),
            ),
          )
        }
      >
        Создать proxy исходника
      </button>
      <button
        onClick={() => {
          setRow(null);
          setToken('');
          setDraft({
            schemaVersion: 1,
            title: 'Animatic',
            storyboardRevisionId: null,
            fps: { numerator: 24, denominator: 1 },
            durationFrames: 48,
            tracks: [],
            markers: [],
            notes: '',
          });
        }}
      >
        Новый аниматик
      </button>
      <select
        aria-label="Timeline revision"
        value={row?.id ?? ''}
        onChange={(e) =>
          void run(async () => {
            const r = await textRequest(base + '/timelines/' + e.target.value, csrf);
            setRow(r);
            setDraft(r.document);
            setToken('');
          })
        }
      >
        <option value="">Открыть</option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.title} v{i.version}
          </option>
        ))}
      </select>
      {row && (
        <fieldset>
          <legend>Блокировка на 30 секунд</legend>
          {(['acquire', 'release', 'override'] as const).map((action) => (
            <button
              key={action}
              onClick={() =>
                void run(async () => {
                  const r = await textRequest(base + '/timelines/' + row.id + '/lock', csrf, {
                    action,
                    ...(token ? { token } : {}),
                  });
                  setToken(r.token ?? '');
                  setMessage(r.released ? 'Lock released' : 'Lock acquired');
                })
              }
            >
              {action}
            </button>
          ))}
        </fieldset>
      )}
      <label>
        Название аниматика
        <input
          value={draft.title}
          onChange={(e) =>
            change((d) => {
              d.title = e.target.value;
            })
          }
        />
      </label>
      <label>
        Storyboard revision ID
        <input
          value={draft.storyboardRevisionId ?? ''}
          onChange={(e) =>
            change((d) => {
              d.storyboardRevisionId = e.target.value || null;
            })
          }
        />
      </label>
      <label>
        FPS
        <select
          value={`${draft.fps.numerator}/${draft.fps.denominator}`}
          onChange={(e) =>
            change((d) => {
              const [n, q] = e.target.value.split('/').map(Number);
              d.fps = { numerator: n!, denominator: q! };
            })
          }
        >
          {['24/1', '25/1', '30/1', '30000/1001'].map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
      </label>
      <label>
        Длительность в кадрах
        <input
          type="number"
          value={draft.durationFrames}
          onChange={(e) =>
            change((d) => {
              d.durationFrames = Number(e.target.value);
            })
          }
        />
      </label>
      <div role="img" aria-label="Timeline overview">
        {draft.tracks.map((t) => (
          <div key={t.id}>
            {t.kind}
            <div style={{ position: 'relative', height: 25, background: '#eee' }}>
              {t.clips.map((c) => (
                <span
                  key={c.id}
                  style={{
                    position: 'absolute',
                    left: `${(100 * c.startFrame) / draft.durationFrames}%`,
                    width: `${(100 * c.durationFrames) / draft.durationFrames}%`,
                    background: '#5684ad',
                    color: '#fff',
                    height: 22,
                    overflow: 'hidden',
                  }}
                >
                  {c.caption || 'Clip'}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <button
        onClick={() =>
          change((d) => {
            d.tracks.push({
              id: crypto.randomUUID(),
              kind: 'shots',
              muted: false,
              volume: 1,
              clips: [],
            });
          })
        }
      >
        Добавить дорожку
      </button>
      {draft.tracks.map((t, i) => (
        <fieldset key={t.id}>
          <legend>Дорожка {i + 1}</legend>
          <select
            aria-label={`Track kind ${i + 1}`}
            value={t.kind}
            onChange={(e) =>
              change((d) => {
                d.tracks[i]!.kind = e.target.value as MediaTrack['kind'];
              })
            }
          >
            {['shots', 'dialogue', 'music', 'fx', 'temp-voice'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <label>
            Mute
            <input
              type="checkbox"
              checked={t.muted}
              onChange={(e) =>
                change((d) => {
                  d.tracks[i]!.muted = e.target.checked;
                })
              }
            />
          </label>
          <label>
            Volume
            <input
              type="number"
              step="0.1"
              min="0"
              max="2"
              value={t.volume}
              onChange={(e) =>
                change((d) => {
                  d.tracks[i]!.volume = Number(e.target.value);
                })
              }
            />
          </label>
          <table>
            <caption>Текстовая альтернатива timeline</caption>
            <thead>
              <tr>
                <th>Клип</th>
                <th>Источник media ID / image version ID</th>
                <th>Start/trim/duration frames</th>
                <th>Caption и заметки</th>
                <th>Порядок</th>
              </tr>
            </thead>
            <tbody>
              {t.clips.map((c, j) => (
                <tr key={c.id}>
                  <td>{j + 1}</td>
                  <td>
                    {(['sourceId', 'imageVersionId', 'shotPanelId'] as const).map((k) => (
                      <label key={k}>
                        {k}
                        <input
                          value={c[k] ?? ''}
                          onChange={(e) =>
                            change((d) => {
                              d.tracks[i]!.clips[j]![k] = e.target.value || null;
                            })
                          }
                        />
                      </label>
                    ))}
                  </td>
                  <td>
                    {(['startFrame', 'trimFrame', 'durationFrames'] as const).map((k) => (
                      <label key={k}>
                        {k}
                        <input
                          type="number"
                          value={c[k]}
                          onChange={(e) =>
                            change((d) => {
                              d.tracks[i]!.clips[j]![k] = Number(e.target.value);
                            })
                          }
                        />
                      </label>
                    ))}
                  </td>
                  <td>
                    {(['caption', 'notes'] as const).map((k) => (
                      <label key={k}>
                        {k}
                        <textarea
                          value={c[k]}
                          onChange={(e) =>
                            change((d) => {
                              d.tracks[i]!.clips[j]![k] = e.target.value;
                            })
                          }
                        />
                      </label>
                    ))}
                  </td>
                  <td>
                    <button
                      disabled={!j}
                      onClick={() =>
                        change((d) => {
                          const clips = d.tracks[i]!.clips;
                          [clips[j - 1], clips[j]] = [clips[j]!, clips[j - 1]!];
                          let at = 0;
                          for (const clip of clips) {
                            clip.startFrame = at;
                            at += clip.durationFrames;
                          }
                        })
                      }
                    >
                      Выше и собрать по порядку
                    </button>
                    <button
                      onClick={() =>
                        change((d) => {
                          d.tracks[i]!.clips.splice(j, 1);
                        })
                      }
                    >
                      Удалить клип
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button
            onClick={() =>
              change((d) => {
                d.tracks[i]!.clips.push({
                  id: crypto.randomUUID(),
                  sourceId: null,
                  imageVersionId: null,
                  shotPanelId: null,
                  startFrame: 0,
                  trimFrame: 0,
                  durationFrames: 24,
                  caption: '',
                  notes: '',
                });
              })
            }
          >
            Добавить клип
          </button>
        </fieldset>
      ))}
      <button
        onClick={() =>
          change((d) => {
            d.markers.push({ id: crypto.randomUUID(), frame: 0, text: '' });
          })
        }
      >
        Добавить marker
      </button>
      {draft.markers.map((m, i) => (
        <div key={m.id}>
          <label>
            Marker frame
            <input
              type="number"
              value={m.frame}
              onChange={(e) =>
                change((d) => {
                  d.markers[i]!.frame = Number(e.target.value);
                })
              }
            />
          </label>
          <label>
            Marker text
            <input
              value={m.text}
              onChange={(e) =>
                change((d) => {
                  d.markers[i]!.text = e.target.value;
                })
              }
            />
          </label>
        </div>
      ))}
      <label>
        Author notes
        <textarea
          aria-label="Author notes"
          value={draft.notes}
          onChange={(e) =>
            change((d) => {
              d.notes = e.target.value;
            })
          }
        />
      </label>
      <button
        onClick={() =>
          void run(async () => {
            const s = await textRequest(base + '/timelines', csrf, {
              document: draft,
              expectedVersion: row?.version ?? 0,
              ...(row ? { documentId: row.document_id, lockToken: token } : {}),
            });
            setRow(await textRequest(base + '/timelines/' + s.id, csrf));
            await refresh();
            setMessage('Timeline saved');
          })
        }
      >
        Сохранить аниматик
      </button>
      <p role="status">{message}</p>
    </section>
  );
}
