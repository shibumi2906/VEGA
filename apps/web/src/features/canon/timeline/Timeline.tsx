import { ui } from '@vega/i18n';
export interface TimelineRow {
  id: string;
  event_id: string;
  version: number;
  label: string;
  kind: string;
  story_time: { calendar: string; unit: 'year' | 'day'; from: number; to: number | null };
  entity_version_id: string | null;
  expected_age: number | null;
  work_id: string | null;
  revision_id: string | null;
  node_id: string | null;
}
export function Timeline({
  events,
  onMove,
}: {
  events: TimelineRow[];
  onMove: (event: TimelineRow, time: number) => Promise<void>;
}) {
  return (
    <ol aria-label={ui('ui.c26e368e20bc')}>
      {[...events]
        .sort((a, b) => a.story_time.from - b.story_time.from)
        .map((e) => (
          <li key={e.id}>
            <form
              aria-label={'Событие ' + e.label}
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                void onMove(e, Number(data.get('time')));
              }}
            >
              <p>
                {e.label} · {e.story_time.from} {e.story_time.unit}
                {ui('ui.aaca4567c964')}
                {e.version}
              </p>
              <label>
                {ui('ui.b331a58bba16')}
                <input name="time" type="number" defaultValue={e.story_time.from} required />
              </label>
              <button>{ui('ui.30491ca7b78e')}</button>
            </form>
          </li>
        ))}
    </ol>
  );
}
