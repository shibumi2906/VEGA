import { useState } from 'react';
import { textRequest } from '../collaboration/TextWorkspace';
export function ScreenProfiles({ projectId, csrf }: { projectId: string; csrf: string }) {
  const [id, setId] = useState(''),
    [format, setFormat] = useState('vertical'),
    [episodes, setEpisodes] = useState(3),
    [targetMs, setTarget] = useState(90000),
    [message, setMessage] = useState('');
  const [plan, setPlan] = useState<{
    hash: string;
    chunks: unknown[];
    nodes: { id: string; data: { type: string; title: string } }[];
  } | null>(null);
  const [job, setJob] = useState('');
  const profile = {
    format,
    episodes,
    seasons: 1,
    targetMs,
    arcs: ['choice', 'consequence'],
    orientation: ['vertical', 'shorts'].includes(format) ? 'portrait' : 'landscape',
    safeZones: { top: 0.1, bottom: 0.2, left: 0.08, right: 0.08 },
  };
  async function run(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      setMessage(String(e));
    }
  }
  return (
    <section aria-label="Экранные профили">
      <h2>Фильм, сериал и короткие форматы</h2>
      <label>
        Версия мандата
        <input
          value={id}
          onChange={(e) => {
            setId(e.target.value);
            setPlan(null);
          }}
        />
      </label>
      <label>
        Формат
        <select
          value={format}
          onChange={(e) => {
            setFormat(e.target.value);
            setPlan(null);
          }}
        >
          {['film', 'series', 'vertical', 'shorts'].map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
      </label>
      <label>
        Эпизоды
        <input
          type="number"
          min="1"
          max="50"
          value={episodes}
          onChange={(e) => {
            setEpisodes(+e.target.value);
            setPlan(null);
          }}
        />
      </label>
      <label>
        Целевой хронометраж эпизода, мс
        <input
          type="number"
          min="1000"
          value={targetMs}
          onChange={(e) => {
            setTarget(+e.target.value);
            setPlan(null);
          }}
        />
      </label>
      <p>
        Ориентация: {profile.orientation}; safe zones: 10% сверху, 20% снизу, 8% по бокам. Сезон 1;
        арки choice/consequence.
      </p>
      <button
        onClick={() =>
          void run(async () =>
            setPlan(
              await textRequest(`/v1/projects/${projectId}/adaptations/${id}/screen-plan`, csrf, {
                profile,
              }),
            ),
          )
        }
      >
        План экранной адаптации
      </button>
      {plan && (
        <>
          <ol>
            {plan.nodes
              .filter((n) => n.data.title)
              .map((n) => (
                <li key={n.id}>
                  {n.data.type}: {n.data.title}
                </li>
              ))}
          </ol>
          <button
            onClick={() =>
              void run(async () => {
                const q = await textRequest(`/v1/projects/${projectId}/ai/quotes`, csrf, {
                  routeId: 'screenplay.scene-fake-1',
                  capability: 'screenplay.scene',
                  maxUnits: 200,
                  chunks: plan.chunks.length,
                });
                const r = await textRequest(
                  `/v1/projects/${projectId}/adaptations/${id}/screen-start`,
                  csrf,
                  { profile, quoteId: q.id, planHash: plan.hash },
                );
                setJob(r.id);
                setMessage(`Fake job ${r.id}; ${r.chunks} chunks. Результат в центре заданий.`);
              })
            }
          >
            Запустить Fake
          </button>
        </>
      )}
      {job && (
        <button
          onClick={() =>
            void run(async () => {
              const r = await textRequest(`/v1/ai/jobs/${job}`, csrf);
              const computedMs =
                r.result_nodes
                  ?.filter((n: { data: { ai?: unknown } }) => n.data.ai)
                  .reduce(
                    (sum: number, n: { text: string }) =>
                      sum + Math.round((n.text.trim().split(/\s+/).length * 60000) / 150),
                    0,
                  ) ?? 0;
              const target = targetMs * (format === 'film' ? 1 : episodes);
              setMessage(
                `Цель ${target} мс; расчёт ${computedMs} мс; отклонение ${computedMs - target} мс.`,
              );
            })
          }
        >
          Проверить хронометраж результата
        </button>
      )}
      <p role="status">{message}</p>
    </section>
  );
}
