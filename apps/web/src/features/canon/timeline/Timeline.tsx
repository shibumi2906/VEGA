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
    <ol aria-label="Временная шкала">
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
                {e.label} · {e.story_time.from} {e.story_time.unit} · версия {e.version}
              </p>
              <label>
                Новое время события
                <input name="time" type="number" defaultValue={e.story_time.from} required />
              </label>
              <button>Перенести событие</button>
            </form>
          </li>
        ))}
    </ol>
  );
}
