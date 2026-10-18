import { useEffect, useState } from 'react';
import { textRequest } from '../collaboration/TextWorkspace';
interface Task {
  id: string;
  title: string;
  status: string;
  version: number;
  owner_id: string;
  due_at: string | null;
  priority: string;
}
interface Note {
  id: string;
  kind: string;
  mail_state: string;
}
export function TasksPanel({
  projectId,
  csrf,
  userId,
}: {
  projectId: string;
  csrf: string;
  userId: string;
}) {
  const [tasks, setTasks] = useState<Task[]>([]),
    [notes, setNotes] = useState<Note[]>([]),
    [source, setSource] = useState<Record<string, unknown> | null>(null),
    [title, setTitle] = useState(''),
    [owner, setOwner] = useState(userId),
    [due, setDue] = useState(''),
    [priority, setPriority] = useState('normal'),
    [email, setEmail] = useState(false),
    [error, setError] = useState('');
  const path = `/v1/projects/${projectId}/tasks`;
  const refresh = async () => {
    setTasks((await textRequest(path, csrf)).items);
    setNotes((await textRequest('/v1/notifications', csrf)).items);
    setEmail((await textRequest('/v1/notifications/settings', csrf)).emailEnabled);
  };
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await refresh();
      setError('');
    } catch (e) {
      setError(String(e));
    }
  };
  useEffect(() => {
    void run(refresh);
    const select = (event: Event) => {
      const value = (event as CustomEvent<{ projectId: string; source: Record<string, unknown> }>)
        .detail;
      if (value.projectId === projectId) {
        setSource(value.source);
        setTitle('Редакционная задача');
      }
    };
    window.addEventListener('vega-task-source', select);
    return () => window.removeEventListener('vega-task-source', select);
  }, [projectId]);
  return (
    <section aria-label="Задачи и уведомления">
      <h3>Задачи и уведомления</h3>
      <button onClick={() => void run(refresh)}>Обновить задачи</button>
      <p>Выберите «Создать задачу» у комментария или проблемы канона.</p>
      {source && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(() =>
              textRequest(path, csrf, {
                source,
                title,
                ownerId: owner,
                priority,
                ...(due ? { dueAt: new Date(due).toISOString() } : {}),
              }),
            );
          }}
        >
          <p>Источник: {JSON.stringify(source)}</p>
          <label>
            Название задачи
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              maxLength={300}
            />
          </label>
          <label>
            Ответственный (UUID)
            <input value={owner} onChange={(e) => setOwner(e.target.value)} required />
          </label>
          <label>
            Срок
            <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
          <label>
            Приоритет
            <select value={priority} onChange={(e) => setPriority(e.target.value)}>
              {['low', 'normal', 'high'].map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <button>Сохранить задачу</button>
        </form>
      )}
      <ul>
        {tasks.map((t) => (
          <li key={t.id}>
            {t.title} · {t.status} · {t.priority} · {t.due_at ?? 'без срока'} · {t.owner_id}
            <button
              onClick={() =>
                void run(() =>
                  textRequest(path + '/' + t.id + '/status', csrf, {
                    expectedVersion: t.version,
                    status: t.status === 'open' ? 'done' : 'open',
                  }),
                )
              }
            >
              {t.status === 'open' ? 'Завершить задачу' : 'Открыть задачу'}
            </button>
          </li>
        ))}
      </ul>
      <label>
        <input
          type="checkbox"
          checked={email}
          onChange={(e) =>
            void run(() =>
              textRequest('/v1/notifications/settings', csrf, { emailEnabled: e.target.checked }),
            )
          }
        />
        Уведомления по почте
      </label>
      <button onClick={() => void run(() => textRequest('/v1/notifications/deliver', csrf, {}))}>
        Доставить почтовые уведомления
      </button>
      <ul>
        {notes.map((n) => (
          <li key={n.id}>
            {n.kind} · почта: {n.mail_state}
            <button
              onClick={() =>
                void run(() => textRequest('/v1/notifications/' + n.id + '/read', csrf, {}))
              }
            >
              Прочитано
            </button>
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
      <p>Завершение задачи не утверждает материал.</p>
    </section>
  );
}
