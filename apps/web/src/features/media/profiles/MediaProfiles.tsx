import { ui } from '@vega/i18n';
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
    <section className="vega-studio" aria-label={ui('ui.49a1688ee164')}>
      <h2>{ui('ui.695e904356e2')}</h2>
      <p>{ui('ui.14dda1d0a89a')}</p>
      <select
        aria-label={ui('ui.31d3b67858f5')}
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
        {ui('ui.2c6c165c67b7')}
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
        {ui('ui.13345440d3fb')}
      </button>
      <label>
        {ui('ui.c69cc8fffa25')}
        <input
          value={draft.title}
          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
        />
      </label>
      <label>
        {ui('ui.905b89600590')}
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
        {ui('ui.54e4c5808146')}
        <textarea
          aria-label={ui('ui.54e4c5808146')}
          value={draft.motion.notes}
          onChange={(e) =>
            setDraft({ ...draft, motion: { ...draft.motion, notes: e.target.value } })
          }
        />
      </label>
      <label>
        {ui('ui.fb6cdc30a8a7')}
        <input
          type="number"
          value={draft.editing.cutFrames}
          onChange={(e) =>
            setDraft({ ...draft, editing: { ...draft.editing, cutFrames: Number(e.target.value) } })
          }
        />
      </label>
      <label>
        {ui('ui.2fe70464aadf')}
        <select
          value={draft.editing.transition}
          onChange={(e) =>
            setDraft({
              ...draft,
              editing: { ...draft.editing, transition: e.target.value as 'cut' | 'dissolve' },
            })
          }
        >
          <option value="cut">{ui('ui.378bfce5cda2')}</option>
          <option value="dissolve">{ui('ui.8364d8645a7c')}</option>
        </select>
      </label>
      <label>
        {ui('ui.979d41a96a97')}
        <input
          type="number"
          value={draft.sound.tempoBpm}
          onChange={(e) =>
            setDraft({ ...draft, sound: { ...draft.sound, tempoBpm: Number(e.target.value) } })
          }
        />
      </label>
      <label>
        {ui('ui.a0b8867f595c')}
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
        {ui('ui.4bec3e5426fa')}
        <textarea
          aria-label={ui('ui.5bb6343b5ff2')}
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
        {ui('ui.d431aaf4e365')}
      </button>
      <label>
        {ui('ui.5e8896cd9256')}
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
        {ui('ui.b8fc43f5825d')}
      </button>
      <pre role="status">{report}</pre>
    </section>
  );
}
