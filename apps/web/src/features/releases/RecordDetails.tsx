import './release-tools.css';
const states: Record<string, string> = {
  open: 'Открыта',
  done: 'Завершена',
  cancelled: 'Отменена',
  queued: 'В очереди',
  sending: 'Отправляется',
  unknown: 'Требуется сверка',
  published: 'Опубликовано в симуляторе',
  recalled: 'Отозвано из симулятора',
  not_found: 'Канал не подтвердил публикацию',
  failed: 'Ошибка',
  working: 'Рабочая версия',
  editing: 'Редактируется',
  approved: 'Утверждено',
  released: 'Выпущено',
  archived: 'В архиве',
  review: 'На проверке',
  committed: 'Импортировано',
};
interface RecordView {
  id?: string;
  title?: string;
  name?: string;
  projectId?: string;
  revisionId?: string;
  sourceHash?: string;
  state?: string;
  status?: string;
  market?: string;
  spent_micros?: string;
  currency?: string;
  similarity?: number;
  node?: { text?: string } | null;
  project?: { name?: string };
  metadata?: { title?: string };
  manifest?: { sections?: Record<string, { count: number }>; exclusions?: { reason: string }[] };
  sections?: Record<string, { count: number }>;
  exclusions?: { reason: string }[];
  primaryDataChanged?: boolean;
}
const sections: Record<string, string> = {
  canon: 'Канон',
  works: 'Произведения',
  revisions: 'Версии',
  dependencies: 'Связи',
  profiles: 'Профили',
  rights: 'Права',
  assets: 'Ресурсы',
};
export function RecordDetails({ label, records }: { label: string; records: unknown[] }) {
  return (
    <div aria-label={label}>
      {records.length === 0 ? (
        <p>Нет записей</p>
      ) : (
        records.map((value, index) => {
          const row = (value ?? {}) as RecordView,
            counts = row.sections ?? row.manifest?.sections,
            exclusions = row.exclusions ?? row.manifest?.exclusions;
          return (
            <article key={row.id ?? index} className="vega-record">
              <h4>{row.title ?? row.name ?? row.project?.name ?? row.metadata?.title ?? label}</h4>
              {row.node?.text && <p className="vega-source-text">{row.node.text}</p>}
              {(row.state ?? row.status) && (
                <p>Состояние: {states[row.state ?? row.status ?? ''] ?? 'Требует проверки'}</p>
              )}
              {row.projectId && <p>Проект: {row.projectId}</p>}
              {row.revisionId && <p>Версия: {row.revisionId}</p>}
              {row.market && <p>Рынок: {row.market}</p>}
              {row.sourceHash && <p className="vega-hash">SHA-256 источника: {row.sourceHash}</p>}
              {row.similarity !== undefined && (
                <p>
                  Похожесть: {Math.round(row.similarity * 100)}%. Требуется сравнение человеком.
                </p>
              )}
              {row.spent_micros !== undefined && (
                <p>
                  Расходы: {(Number(row.spent_micros) / 1000000).toFixed(2)} {row.currency}
                </p>
              )}
              {row.primaryDataChanged === false && (
                <p>Проверка выполнена без изменения основных данных.</p>
              )}
              {counts && (
                <dl className="vega-counts">
                  {Object.entries(counts).map(([key, count]) => (
                    <div key={key}>
                      <dt>{sections[key] ?? key}</dt>
                      <dd>{count.count}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {!!exclusions?.length && (
                <details>
                  <summary>Причины исключений ({exclusions.length})</summary>
                  <ul>
                    {exclusions.map((e, i) => (
                      <li key={i}>{e.reason}</li>
                    ))}
                  </ul>
                </details>
              )}
              <details>
                <summary>Все поля для проверки</summary>
                <pre>{JSON.stringify(value, null, 2)}</pre>
              </details>
            </article>
          );
        })
      )}
    </div>
  );
}
