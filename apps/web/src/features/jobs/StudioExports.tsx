import { operatorError, stateLabel } from '@vega/i18n';
import { ui } from '@vega/i18n';
import { useState } from 'react';
import { textRequest } from '../collaboration/TextWorkspace';
export function StudioExports({
  base,
  sourceId,
  csrf,
  formats,
  input,
}: {
  base: string;
  sourceId: string;
  csrf: string;
  formats: string[];
  input?: () => Record<string, unknown>;
}) {
  const [format, setFormat] = useState(formats[0]!),
    [id, setId] = useState(''),
    [message, setMessage] = useState('');
  async function run(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      setMessage(operatorError(e));
    }
  }
  return (
    <fieldset>
      <legend>{ui('ui.d2ab5a1bb639')}</legend>
      <select
        aria-label={ui('ui.1f1e7836e301')}
        value={format}
        onChange={(e) => setFormat(e.target.value)}
      >
        {formats.map((f) => (
          <option key={f}>{f}</option>
        ))}
      </select>
      <button
        onClick={() =>
          void run(async () => {
            const j = await textRequest(base + '/' + sourceId + '/exports', csrf, {
              format,
              ...input?.(),
            });
            setId(j.id);
            setMessage(stateLabel(j.state));
          })
        }
      >
        {ui('ui.6e7da566c7b0')}
      </button>
      <label>
        {ui('ui.a6916167f76c')}
        <input value={id} onChange={(e) => setId(e.target.value)} />
      </label>
      <button
        onClick={() =>
          void run(async () => {
            const r = await textRequest(base + '/exports/' + id, csrf);
            setMessage(stateLabel(r.state));
            if (!r.bytes) return;
            const url = URL.createObjectURL(
              new Blob([Uint8Array.from(atob(r.bytes), (c) => c.charCodeAt(0))]),
            );
            const a = document.createElement('a');
            a.href = url;
            a.download = 'vega-' + r.id + '.' + (r.format === 'editable' ? 'zip' : r.format);
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          })
        }
      >
        {ui('ui.4a9c06ca5496')}
      </button>
      <p role="status">{message}</p>
    </fieldset>
  );
}
