import { ui } from '@vega/i18n';
import { useState } from 'react';
export function LicenseEditor({
  versionId,
  csrf,
  evidence,
  onSaved,
}: {
  versionId: string;
  csrf: string;
  evidence: { versionId: string; name: string }[];
  onSaved: () => Promise<void>;
}) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  return (
    <form
      aria-label={ui('ui.6f2ebaf241b5')}
      onSubmit={(e) => {
        e.preventDefault();
        const d = new FormData(e.currentTarget);
        setBusy(true);
        setError('');
        void (async () => {
          try {
            const response = await fetch('/v1/resources/versions/' + versionId + '/licenses', {
              method: 'POST',
              headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
              body: JSON.stringify({
                terms: {
                  holder: { kind: String(d.get('kind')), name: String(d.get('holder')) },
                  basis: String(d.get('basis')),
                  territories: String(d.get('territory'))
                    .split(',')
                    .map((x) => x.trim()),
                  channels: String(d.get('channel'))
                    .split(',')
                    .map((x) => x.trim()),
                  ai: d.has('ai'),
                  validFrom: new Date(String(d.get('from'))).toISOString(),
                  validUntil: new Date(String(d.get('until'))).toISOString(),
                },
                ...(d.get('evidence') ? { evidenceId: String(d.get('evidence')) } : {}),
              }),
            });
            if (!response.ok) throw new Error('Права не сохранены: ' + response.status);
            await onSaved();
          } catch (err) {
            setError(String(err));
          } finally {
            setBusy(false);
          }
        })();
      }}
    >
      <h4>{ui('ui.6f2ebaf241b5')}</h4>
      <label>
        {ui('ui.bdbf10b64c44')}
        <input name="holder" required maxLength={300} />
      </label>
      <label>
        {ui('ui.a79d280c2ec3')}
        <select name="kind">
          <option value="person">{ui('ui.bcb4b765448b')}</option>
          <option value="organization">{ui('ui.64d92044a1ff')}</option>
        </select>
      </label>
      <label>
        {ui('ui.0369683b41e6')}
        <select name="basis">
          <option value="owned">{ui('ui.d900ef390d7a')}</option>
          <option value="licensed">{ui('ui.133595a7bd06')}</option>
        </select>
      </label>
      <label>
        {ui('ui.2b8b1a789258')}
        <input name="territory" required placeholder={ui('ui.1b4d39ba1893')} />
      </label>
      <label>
        {ui('ui.f31014368cbf')}
        <input name="channel" required placeholder={ui('ui.a6018e14a798')} />
      </label>
      <label>
        {ui('ui.f79d7e9d94d5')}
        <input name="from" type="date" required />
      </label>
      <label>
        {ui('ui.97b8783453d5')}
        <input name="until" type="date" required />
      </label>
      <label>
        <input name="ai" type="checkbox" />
        {ui('ui.f6a2a362d52c')}
      </label>
      <label>
        {ui('ui.fcc2bd37d075')}
        <select name="evidence">
          <option value="">{ui('ui.73ff3c01c5e3')}</option>
          {evidence.map((v) => (
            <option key={v.versionId} value={v.versionId}>
              {v.name}
            </option>
          ))}
        </select>
      </label>
      <button disabled={busy}>{ui('ui.faef546c4eee')}</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
