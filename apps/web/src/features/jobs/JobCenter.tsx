import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
import { useEffect, useState } from 'react';
interface JobView {
  id: string;
  state: string;
  version: number;
  attempt: number;
  max_attempts: number;
  error_class: string | null;
  result: unknown;
  total: number;
  completed: number;
}
const labels: Record<string, string> = {
  queued: 'В очереди',
  policy_check: 'Проверка прав',
  running: 'Выполняется',
  waiting_external: 'Ожидание внешнего ответа',
  validating: 'Проверка результата',
  completed: 'Готово',
  waiting_user: 'Требуется решение',
  retry_wait: 'Ожидает повтора',
  cancel_requested: 'Отмена запрошена',
  cancelled: 'Отменено',
  failed: 'Ошибка',
  reconciliation_required: 'Требуется сверка',
};
export function JobCenter({ projectId, csrf }: { projectId: string; csrf: string }) {
  const [items, setItems] = useState<JobView[]>([]),
    [error, setError] = useState(''),
    [detail, setDetail] = useState<unknown>(null);
  useEffect(() => {
    let alive = true,
      timer: ReturnType<typeof setTimeout>,
      delay = 500;
    const poll = async () => {
      try {
        const r = await fetch('/v1/jobs?projectId=' + projectId);
        if (!r.ok) throw new Error('Задания недоступны: ' + r.status);
        const data = (await r.json()) as { items: JobView[] };
        if (alive) {
          setItems(data.items);
          setError('');
        }
        delay = 500;
      } catch (e) {
        if (alive) setError(operatorError(e));
        delay = Math.min(8000, delay * 2);
      } finally {
        if (alive) timer = setTimeout(() => void poll(), delay);
      }
    };
    void poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [projectId]);
  async function action(id: string, command: string) {
    try {
      const r = await fetch('/v1/jobs/' + id + '/' + command, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
        body: '{}',
      });
      if (!r.ok) throw new Error('Действие недоступно: ' + r.status);
      setDetail(await r.json());
    } catch (e) {
      setError(operatorError(e));
    }
  }
  return (
    <section aria-label={ui('ui.7dee734453f3')}>
      <h3>{ui('ui.7dee734453f3')}</h3>
      {error && <p role="alert">{error}</p>}
      <div aria-live="polite">
        {items.length === 0
          ? 'Заданий пока нет'
          : items.map((j) => (
              <article key={j.id} data-job-id={j.id}>
                <h4>{labels[j.state] ?? j.state}</h4>
                <p>
                  {j.completed}/{j.total}
                  {ui('ui.0aa2141066be')}
                  {j.attempt}/{j.max_attempts}
                </p>
                {j.completed > 0 && j.state !== 'completed' && <p>{ui('ui.40dbd1500624')}</p>}
                {j.state === 'reconciliation_required' && <p>{ui('ui.bdd7e0c77aeb')}</p>}
                <button
                  onClick={() => {
                    void fetch('/v1/jobs/' + j.id)
                      .then(async (r) => {
                        if (!r.ok) throw new Error('Нет доступа');
                        setDetail(await r.json());
                      })
                      .catch((e) => setError(operatorError(e)));
                  }}
                >
                  {ui('ui.c9d4d5e614f7')}
                </button>
                {!['completed', 'cancelled', 'failed'].includes(j.state) && (
                  <button onClick={() => void action(j.id, 'cancel')}>
                    {ui('ui.7c47f7292ba4')}
                  </button>
                )}
                {['failed', 'retry_wait'].includes(j.state) &&
                  j.error_class === 'transient' &&
                  j.attempt < j.max_attempts && (
                    <button onClick={() => void action(j.id, 'retry')}>
                      {ui('ui.5189135a6110')}
                    </button>
                  )}
                {j.state === 'reconciliation_required' && (
                  <button onClick={() => void action(j.id, 'reconcile')}>
                    {ui('ui.161dcae7fed5')}
                  </button>
                )}
                {j.result != null && <pre>{JSON.stringify(j.result, null, 2)}</pre>}
              </article>
            ))}
      </div>
      {detail != null && (
        <pre aria-label={ui('ui.81c92784e55b')}>{JSON.stringify(detail, null, 2)}</pre>
      )}
    </section>
  );
}
