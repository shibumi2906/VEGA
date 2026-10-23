import { ui } from '@vega/i18n';
import type { SoundCue, DirectorScene } from '@vega/domain/director';
export function SoundEditor({
  value,
  durationMs,
  onChange,
}: {
  value: SoundCue[];
  durationMs: number;
  onChange: (value: SoundCue[]) => void;
}) {
  const update = <K extends keyof SoundCue>(i: number, key: K, next: SoundCue[K]) =>
    onChange(value.map((cue, index) => (index === i ? { ...cue, [key]: next } : cue)));
  return (
    <div>
      {value.map((cue, i) => (
        <fieldset key={cue.id}>
          <legend>
            {ui('ui.84d54a5187e5')}
            {i + 1}
          </legend>
          <label>
            {ui('ui.5b6397875bb4')}
            <select
              value={cue.kind}
              onChange={(e) => update(i, 'kind', e.target.value as SoundCue['kind'])}
            >
              <option value="speech">{ui('ui.836c368fffb5')}</option>
              <option value="music">{ui('ui.26d99df6eab5')}</option>
              <option value="fx">{ui('ui.e39133631f6b')}</option>
            </select>
          </label>
          {(['track', 'text', 'notes'] as const).map((key) => (
            <label key={key}>
              {
                (
                  {
                    track: 'Дорожка',
                    text: 'Текст звука',
                    notes: 'Заметки к звуку',
                    startMs: 'Начало звука, мс',
                    durationMs: 'Длительность звука, мс',
                  } as Record<string, string>
                )[key]
              }
              <input value={cue[key]} onChange={(e) => update(i, key, e.target.value)} />
            </label>
          ))}
          <label>
            {ui('ui.79a08f1ccc89')}
            <input
              value={cue.assetVersionId ?? ''}
              onChange={(e) => update(i, 'assetVersionId', e.target.value || null)}
            />
          </label>
          {(['startMs', 'durationMs'] as const).map((key) => (
            <label key={key}>
              {
                (
                  {
                    track: 'Дорожка',
                    text: 'Текст звука',
                    notes: 'Заметки к звуку',
                    startMs: 'Начало звука, мс',
                    durationMs: 'Длительность звука, мс',
                  } as Record<string, string>
                )[key]
              }
              <input
                type="number"
                min={key === 'startMs' ? 0 : 1}
                value={cue[key]}
                onChange={(e) => update(i, key, Number(e.target.value))}
              />
            </label>
          ))}
          {(cue.startMs < 0 ||
            cue.durationMs <= 0 ||
            cue.startMs + cue.durationMs > durationMs) && (
            <span role="alert">{ui('ui.8169148f5a3a')}</span>
          )}
          <button onClick={() => onChange(value.filter((_, index) => index !== i))}>
            {ui('ui.6fdc18ca21b4')}
          </button>
        </fieldset>
      ))}
      <button
        disabled={value.length >= 1000}
        onClick={() =>
          onChange([
            ...value,
            {
              id: crypto.randomUUID(),
              kind: 'fx',
              track: 'ambience',
              text: '',
              notes: '',
              assetVersionId: null,
              startMs: 0,
              durationMs: Math.max(1, durationMs),
            },
          ])
        }
      >
        {ui('ui.98e14eb39c66')}
      </button>
    </div>
  );
}
export function GagsEditor({
  value,
  onChange,
}: {
  value: DirectorScene['gags'];
  onChange: (value: DirectorScene['gags']) => void;
}) {
  return (
    <fieldset>
      <legend>{ui('ui.36b717415d0d')}</legend>
      {value.map((gag, i) => (
        <div key={gag.id}>
          {(['text', 'character', 'beat'] as const).map((key) => (
            <label key={key}>
              {{ text: 'Текст гэга', character: 'Персонаж гэга', beat: 'Бит гэга' }[key]}
              <input
                value={gag[key]}
                onChange={(e) =>
                  onChange(
                    value.map((g, index) => (index === i ? { ...g, [key]: e.target.value } : g)),
                  )
                }
              />
            </label>
          ))}
          <button onClick={() => onChange(value.filter((_, index) => index !== i))}>
            {ui('ui.44875502f8be')}
          </button>
        </div>
      ))}
      <button
        disabled={value.length >= 1000}
        onClick={() =>
          onChange([...value, { id: crypto.randomUUID(), text: '', character: '', beat: '' }])
        }
      >
        {ui('ui.8375d3a5fcc7')}
      </button>
    </fieldset>
  );
}
