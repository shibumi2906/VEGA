import { operatorError } from '@vega/i18n';
import { ui } from '@vega/i18n';
import { useState } from 'react';
import { textRequest } from '../../collaboration/TextWorkspace';
interface Revision {
  scope: { organizationId: string; projectId: string; workId: string; branchId: string };
  revisionId: string;
  hash: string;
  version: number;
  title: string;
}
export function ApprovalBundle({ projectId, csrf }: { projectId: string; csrf: string }) {
  const [options, setOptions] = useState<{
      revisions: Revision[];
      canon: { id: string; hash: string }[];
    }>({ revisions: [], canon: [] }),
    [chosen, setChosen] = useState<string[]>([]),
    [canonId, setCanon] = useState(''),
    [review, setReview] = useState<{ token: string } | null>(null),
    [error, setError] = useState(''),
    [reason, setReason] = useState('');
  const base = `/v1/projects/${projectId}/ai/approval`,
    selection = {
      canonId,
      revisions: options.revisions
        .filter((r) => chosen.includes(r.revisionId))
        .map(({ scope, revisionId, hash, version }) => ({ scope, revisionId, hash, version })),
    };
  async function run(fn: () => Promise<void>) {
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(operatorError(e));
    }
  }
  return (
    <section aria-label={ui('ui.71a18714182d')}>
      <h3>{ui('ui.d9561218ab9e')}</h3>
      <button
        onClick={() =>
          void run(async () => {
            setOptions(await textRequest(base, csrf));
            setReview(null);
          })
        }
      >
        {ui('ui.188bf0d75db5')}
      </button>
      {error && <p role="alert">{error}</p>}
      <label>
        {ui('ui.bb665eae3b35')}
        <select
          value={canonId}
          onChange={(e) => {
            setCanon(e.target.value);
            setReview(null);
          }}
        >
          <option value="">{ui('ui.6611eb3ad059')}</option>
          {options.canon.map((c) => (
            <option key={c.id} value={c.id}>
              {c.id}
            </option>
          ))}
        </select>
      </label>
      {options.revisions.map((r) => (
        <label key={r.revisionId}>
          <input
            type="checkbox"
            checked={chosen.includes(r.revisionId)}
            onChange={(e) => {
              setChosen(
                e.target.checked
                  ? [...chosen, r.revisionId]
                  : chosen.filter((id) => id !== r.revisionId),
              );
              setReview(null);
            }}
          />
          {r.title} · {r.revisionId}
        </label>
      ))}
      <button
        disabled={!canonId || !chosen.length}
        onClick={() =>
          void run(async () => setReview(await textRequest(base + '/preview', csrf, { selection })))
        }
      >
        {ui('ui.86093e3f2afd')}
      </button>
      {review && (
        <>
          <pre>{JSON.stringify(review, null, 2)}</pre>
          <label>
            {ui('ui.49fd5cc1b4d7')}
            <input value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <button
            disabled={!reason.trim()}
            onClick={() =>
              void run(async () => {
                await textRequest(base + '/commit', csrf, {
                  selection,
                  token: review.token,
                  reason,
                });
                setReview(null);
                setChosen([]);
                setOptions(await textRequest(base, csrf));
              })
            }
          >
            {ui('ui.992d4f89bc07')}
          </button>
        </>
      )}
    </section>
  );
}
