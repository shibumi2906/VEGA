import { NativeRefinementPanel } from '../../projects/NativeRefinementPanel';
import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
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
      setMessage(operatorError(e));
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
    <section className="vega-studio" aria-label={ui('ui.bd1fce5f4081')}>
      <h2>{ui('ui.dd812214bcb2')}</h2>
      {row && (
        <StudioExports
          base={base + '/timelines'}
          sourceId={row.id}
          csrf={csrf}
          formats={['mp4', 'vtt', 'srt', 'json']}
        />
      )}
      <label>
        {ui('ui.68fbf636e4aa')}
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
        {ui('ui.2a06ffc257d5')}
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
        {ui('ui.425be1b9a932')}
      </button>
      <select
        aria-label={ui('ui.a5b6749fea08')}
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
        <option value="">{ui('ui.ea1f40824607')}</option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.title}
            {ui('ui.e40f814f7ee9')}
            {i.version}
          </option>
        ))}
      </select>
      {row && (
        <fieldset>
          <legend>{ui('ui.ec0311928197')}</legend>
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
                  setMessage(r.released ? ui('ui.59fa8a5281e1') : ui('ui.75185ee74b99'));
                })
              }
            >
              {ui(
                (
                  {
                    acquire: 'ui.lock.acquire',
                    release: 'ui.lock.release',
                    override: 'ui.lock.override',
                  } as const
                )[action],
              )}
            </button>
          ))}
        </fieldset>
      )}
      <label>
        {ui('ui.6b11cd20e00a')}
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
        {ui('ui.7406cfdb2a16')}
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
        {ui('ui.85869174459f')}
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
        {ui('ui.3258698e8a92')}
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
      <div role="img" aria-label={ui('ui.4dc1564b2aed')}>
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
        {ui('ui.2546b110e282')}
      </button>
      {draft.tracks.map((t, i) => (
        <fieldset key={t.id}>
          <legend>
            {ui('ui.5a82a3768862')}
            {i + 1}
          </legend>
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
            {ui('ui.8dd6857baf02')}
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
            {ui('ui.b10fb966d720')}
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
            <caption>{ui('ui.e88a58a3d53f')}</caption>
            <thead>
              <tr>
                <th>{ui('ui.320af97271a0')}</th>
                <th>{ui('ui.dcb7c8bcb6cf')}</th>
                <th>{ui('ui.b207261f19b3')}</th>
                <th>{ui('ui.136af5975007')}</th>
                <th>{ui('ui.f7ca1ccfc66b')}</th>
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
                      {ui('ui.80288a1c603d')}
                    </button>
                    <button
                      onClick={() =>
                        change((d) => {
                          d.tracks[i]!.clips.splice(j, 1);
                        })
                      }
                    >
                      {ui('ui.9f1ed70a7598')}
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
            {ui('ui.7c7d84685045')}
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
        {ui('ui.4f7b3cd4eb72')}
      </button>
      {draft.markers.map((m, i) => (
        <div key={m.id}>
          <label>
            {ui('ui.2cc1ff5e1410')}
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
            {ui('ui.ff61a3c922fe')}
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
        {ui('ui.fb863db23ea0')}
        <textarea
          aria-label={ui('ui.fb863db23ea0')}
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
            setMessage(ui('ui.b82daf4b6cde'));
          })
        }
      >
        {ui('ui.8f621b440ebe')}
      </button>
      <p role="status">{message}</p>
      {row && (
        <NativeRefinementPanel
          key={row.document_id}
          projectId={projectId}
          csrf={csrf}
          sourceRef={{ kind: 'timeline', id: row.id }}
          currentDocument={draft}
          lockToken={token || undefined}
          onSaved={async (ref) => {
            const r = await textRequest(base + '/timelines/' + ref.id, csrf);
            setRow(r);
            setDraft(r.document);
            await refresh();
          }}
        />
      )}
    </section>
  );
}
