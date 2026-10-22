import { useState } from 'react';
import { textRequest } from '../collaboration/TextWorkspace';
export function StudioExports({
  base,
  sourceId,
  csrf,
  formats,
}: {
  base: string;
  sourceId: string;
  csrf: string;
  formats: string[];
}) {
  const [format, setFormat] = useState(formats[0]!),
    [id, setId] = useState(''),
    [message, setMessage] = useState('');
  async function run(fn: () => Promise<void>) {
    try {
      await fn();
    } catch (e) {
      setMessage(String(e));
    }
  }
  return (
    <fieldset>
      <legend>Экспорт</legend>
      <select
        aria-label="Studio export format"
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
            const j = await textRequest(base + '/' + sourceId + '/exports', csrf, { format });
            setId(j.id);
            setMessage(j.state);
          })
        }
      >
        Создать экспорт
      </button>
      <label>
        Studio export job ID
        <input value={id} onChange={(e) => setId(e.target.value)} />
      </label>
      <button
        onClick={() =>
          void run(async () => {
            const r = await textRequest(base + '/exports/' + id, csrf);
            setMessage(r.state);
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
        Скачать экспорт
      </button>
      <p role="status">{message}</p>
    </fieldset>
  );
}
