import { RecordDetails } from '../../releases/RecordDetails';
import { useState } from 'react';
import { textRequest } from '../../collaboration/TextWorkspace';
export function PortabilityPanel({ projectId, csrf }: { projectId: string; csrf: string }) {
  const [recipient, setRecipient] = useState(''),
    [bytes, setBytes] = useState(''),
    [signerFingerprint, setSignerFingerprint] = useState(''),
    [report, setReport] = useState<unknown>(null),
    [ready, setReady] = useState(false),
    [operation, setOperation] = useState(crypto.randomUUID()),
    [error, setError] = useState('');
  const run = async (f: () => Promise<void>) => {
    try {
      await f();
      setError('');
    } catch {
      setError(
        'Не удалось проверить или перенести пакет. Проверьте подпись, права и настройки ключа.',
      );
    }
  };
  return (
    <section className="vega-tool-panel" aria-label="Перенос проекта">
      <h2>Перенос проекта</h2>
      <p>
        Экспорт подписывается и шифруется age. Закрытый ключ остаётся у получателя. Для импорта
        сначала расшифруйте пакет локально; сервер принимает подписанный ZIP своего доверенного
        ключа.
      </p>
      <label>
        Открытый ключ получателя age
        <input value={recipient} onChange={(e) => setRecipient(e.target.value)} />
      </label>
      <button
        disabled={!recipient}
        onClick={() =>
          void run(async () => {
            const r = await textRequest('/v1/projects/' + projectId + '/portability/export', csrf, {
                recipient,
              }),
              data = Uint8Array.from(atob(r.bytes), (c) => c.charCodeAt(0)),
              url = URL.createObjectURL(new Blob([data])),
              a = document.createElement('a');
            a.href = url;
            a.download = 'vega-project.age';
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            setReport(r.manifest);
          })
        }
      >
        Экспортировать зашифрованный пакет
      </button>
      <label>
        Отпечаток доверенного отправителя (для другого сервера)
        <input
          value={signerFingerprint}
          onChange={(e) => {
            setSignerFingerprint(e.target.value);
            setReady(false);
          }}
        />
      </label>
      <label>
        Расшифрованный подписанный ZIP
        <input
          type="file"
          accept=".zip"
          onChange={(e) => {
            const file = e.target.files?.[0];
            setReady(false);
            setOperation(crypto.randomUUID());
            if (file)
              void run(async () => {
                if (file.size > 16 * 1024 * 1024) throw new Error('limit');
                const data = new Uint8Array(await file.arrayBuffer());
                let text = '';
                for (const b of data) text += String.fromCharCode(b);
                setBytes(btoa(text));
              });
          }}
        />
      </label>
      <button
        disabled={!bytes}
        onClick={() =>
          void run(async () => {
            setReport(
              await textRequest('/v1/portability/dry-run', csrf, {
                bytes,
                ...(signerFingerprint ? { signerFingerprint } : {}),
              }),
            );
            setReady(true);
          })
        }
      >
        Проверить без изменения данных
      </button>
      <button
        disabled={!ready}
        onClick={() =>
          void run(async () => {
            const r = await textRequest('/v1/portability/import', csrf, {
              bytes,
              operationId: operation,
              ...(signerFingerprint ? { signerFingerprint } : {}),
            });
            setReport(r);
            setReady(false);
          })
        }
      >
        Импортировать в новый проект
      </button>
      <RecordDetails label="Результат переноса" records={report === null ? [] : [report]} />
      <p role="status">{error}</p>
    </section>
  );
}
