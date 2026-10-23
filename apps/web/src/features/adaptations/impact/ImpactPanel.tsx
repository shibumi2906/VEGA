import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
import { useEffect, useState } from 'react';
import { textRequest } from '../../collaboration/TextWorkspace';
interface Ref {
  kind: string;
  nodeId?: string;
  fragmentId?: string;
}
interface Choice {
  ref: Ref;
  action: string;
  reason: string;
  text?: string;
}
export function ImpactPanel({ projectId, csrf }: { projectId: string; csrf: string }) {
  const base = `/v1/projects/${projectId}/adaptations/impact`;
  const [reports, setReports] = useState<{ id: string; consumers: number }[]>([]),
    [id, setId] = useState('');
  const [choices, setChoices] = useState<Choice[]>([]),
    [key, setKey] = useState(''),
    [preview, setPreview] = useState<{
      hash: string;
      cost: { amount: string };
      updates: { targetNodeId: string; before: string; after: string; mode: string }[];
    } | null>(null),
    [message, setMessage] = useState('');
  useEffect(() => {
    void textRequest(base, csrf)
      .then((r) => setReports(r.items))
      .catch((e) => setMessage(operatorError(e)));
  }, [base, csrf]);
  async function run(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      setMessage(operatorError(e));
    }
  }
  function change(index: number, patch: Partial<Choice>) {
    setChoices(choices.map((c, i) => (i === index ? { ...c, ...patch } : c)));
    setPreview(null);
    setKey(crypto.randomUUID());
  }
  return (
    <section aria-label={ui('ui.6a7e7394bf97')}>
      <h2>{ui('ui.3fa447f2bae2')}</h2>
      <select
        aria-label={ui('ui.d8514f8768e2')}
        value={id}
        onChange={(e) =>
          void run(async () => {
            setId(e.target.value);
            setPreview(null);
            setKey(crypto.randomUUID());
            const r = await textRequest(base + '/' + e.target.value, csrf);
            setChoices(
              r.consumers.map((c: { ref: Ref }) => ({ ref: c.ref, action: 'review', reason: '' })),
            );
          })
        }
      >
        <option value="">{ui('ui.bdd8cba161e8')}</option>
        {reports.map((r) => (
          <option key={r.id} value={r.id}>
            {r.id} ({r.consumers})
          </option>
        ))}
      </select>
      {choices.map((c, i) => (
        <fieldset key={i}>
          <legend>{c.ref.nodeId ?? c.ref.fragmentId ?? c.ref.kind}</legend>
          <select
            aria-label={`Решение ${i + 1}`}
            value={c.action}
            onChange={(e) => change(i, { action: e.target.value })}
          >
            {[
              ['update', 'Обновить предложением'],
              ['keep_exception', 'Сохранить исключение'],
              ['review', 'На проверку'],
              ['task', 'Создать задачу'],
            ].map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <label>
            {ui('ui.442e7ad54796')}
            <input value={c.reason} onChange={(e) => change(i, { reason: e.target.value })} />
          </label>
          {c.action === 'update' && (
            <label>
              {ui('ui.e4bd8dcc8f7a')}
              <textarea
                value={c.text ?? ''}
                onChange={(e) => change(i, { text: e.target.value })}
              />
            </label>
          )}
        </fieldset>
      ))}
      <button
        disabled={!choices.length}
        onClick={() =>
          void run(async () => {
            setPreview(
              await textRequest(base + '/' + id + '/preview', csrf, { input: { key, choices } }),
            );
          })
        }
      >
        {ui('ui.2a614f7f1a1c')}
      </button>
      {preview && (
        <>
          {preview.updates.map((u) => (
            <details key={u.targetNodeId}>
              <summary>
                {u.mode === 'chapter_first_prose_block'
                  ? 'Первый блок прозы выбранной главы'
                  : 'Выбранный текст'}
                {ui('ui.7da4867b7c1b')}
              </summary>
              <p>{ui('ui.4a38273155aa')}</p>
              <pre style={{ maxHeight: 200, overflow: 'auto', whiteSpace: 'pre-wrap' }}>
                {u.before}
              </pre>
              <p>{ui('ui.d39f228868d1')}</p>
              <pre style={{ maxHeight: 200, overflow: 'auto', whiteSpace: 'pre-wrap' }}>
                {u.after}
              </pre>
            </details>
          ))}
          <p>
            {ui('ui.46f283634b99')}
            {preview.cost.amount}
            {ui('ui.4358622f90e1')}
          </p>
          <button
            onClick={() =>
              void run(async () => {
                const r = await textRequest(base + '/' + id + '/decide', csrf, {
                  input: { key, choices },
                  previewHash: preview.hash,
                });
                setMessage(
                  `Решение ${r.id}; предложений: ${r.proposals.length}; задач: ${r.tasks.length}`,
                );
              })
            }
          >
            {ui('ui.3add8fe75dc7')}
          </button>
        </>
      )}
      <p role="status">{message}</p>
    </section>
  );
}
