import { useState } from 'react';
import { mediaStyleTemplate, type MediaStyleProfile } from '@vega/domain/media/profiles';
import { textRequest } from '../../collaboration/TextWorkspace';
export function MediaProfiles({ projectId, csrf }: { projectId: string; csrf: string }) {
  const base = `/v1/projects/${projectId}/media/profiles`,
    [draft, setDraft] = useState<MediaStyleProfile>(mediaStyleTemplate('animation')),
    [row, setRow] = useState<{ id: string; document_id: string; version: number } | null>(null),
    [id, setId] = useState(''),
    [timeline, setTimeline] = useState(''),
    [report, setReport] = useState('');
  async function run(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      setReport(String(e));
    }
  }
  return (
    <section className="vega-studio" aria-label="Медиапрофили">
      <h2>Animation / Anime / K-pop</h2>
      <p>Параметры и план; реальный video adapter выключен.</p>
      <select
        aria-label="Media style kind"
        value={draft.kind}
        onChange={(e) => {
          setDraft(mediaStyleTemplate(e.target.value as MediaStyleProfile['kind']));
          setRow(null);
        }}
      >
        {['animation', 'anime', 'k-pop'].map((k) => (
          <option key={k}>{k}</option>
        ))}
      </select>
      <label>
        Profile revision ID
        <input value={id} onChange={(e) => setId(e.target.value)} />
      </label>
      <button
        onClick={() =>
          void run(async () => {
            const r = await textRequest(base + '/' + id, csrf);
            setRow(r);
            setDraft(r.document);
          })
        }
      >
        Открыть медиапрофиль
      </button>
      <label>
        Название профиля
        <input
          value={draft.title}
          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
        />
      </label>
      <label>
        Motion intensity
        <input
          type="number"
          min="0"
          max="1"
          step="0.1"
          value={draft.motion.intensity}
          onChange={(e) =>
            setDraft({ ...draft, motion: { ...draft.motion, intensity: Number(e.target.value) } })
          }
        />
      </label>
      <label>
        Motion notes
        <textarea
          aria-label="Motion notes"
          value={draft.motion.notes}
          onChange={(e) =>
            setDraft({ ...draft, motion: { ...draft.motion, notes: e.target.value } })
          }
        />
      </label>
      <label>
        Cut frames
        <input
          type="number"
          value={draft.editing.cutFrames}
          onChange={(e) =>
            setDraft({ ...draft, editing: { ...draft.editing, cutFrames: Number(e.target.value) } })
          }
        />
      </label>
      <label>
        Transition
        <select
          value={draft.editing.transition}
          onChange={(e) =>
            setDraft({
              ...draft,
              editing: { ...draft.editing, transition: e.target.value as 'cut' | 'dissolve' },
            })
          }
        >
          <option>cut</option>
          <option>dissolve</option>
        </select>
      </label>
      <label>
        Tempo BPM
        <input
          type="number"
          value={draft.sound.tempoBpm}
          onChange={(e) =>
            setDraft({ ...draft, sound: { ...draft.sound, tempoBpm: Number(e.target.value) } })
          }
        />
      </label>
      <label>
        Loudness LUFS
        <input
          type="number"
          value={draft.sound.loudnessLufs}
          onChange={(e) =>
            setDraft({ ...draft, sound: { ...draft.sound, loudnessLufs: Number(e.target.value) } })
          }
        />
      </label>
      {(['palette', 'musicalStructure', 'choreography', 'fashion', 'constraints'] as const).map(
        (k) => (
          <label key={k}>
            {k}
            <textarea
              aria-label={'Media ' + k}
              value={draft[k].join('\n')}
              onChange={(e) => setDraft({ ...draft, [k]: e.target.value.split('\n') })}
            />
          </label>
        ),
      )}
      <label>
        References JSON
        <textarea
          aria-label="Media profile references JSON"
          value={JSON.stringify(draft.references)}
          onChange={(e) => {
            try {
              setDraft({ ...draft, references: JSON.parse(e.target.value) });
            } catch {
              setReport('Invalid JSON');
            }
          }}
        />
      </label>
      <button
        onClick={() =>
          void run(async () => {
            const s = await textRequest(base, csrf, {
              document: draft,
              expectedVersion: row?.version ?? 0,
              ...(row ? { documentId: row.document_id } : {}),
            });
            setId(s.id);
            setRow(await textRequest(base + '/' + s.id, csrf));
            setReport('Profile saved v' + s.version);
          })
        }
      >
        Сохранить медиапрофиль
      </button>
      <label>
        Timeline for media plan
        <input value={timeline} onChange={(e) => setTimeline(e.target.value)} />
      </label>
      <button
        onClick={() =>
          void run(async () =>
            setReport(
              JSON.stringify(
                await textRequest(base + '/' + id + '/plan', csrf, {
                  timelineRevisionId: timeline,
                }),
                null,
                2,
              ),
            ),
          )
        }
      >
        Подготовить video plan
      </button>
      <pre role="status">{report}</pre>
    </section>
  );
}
