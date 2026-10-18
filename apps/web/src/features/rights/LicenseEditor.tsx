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
      aria-label="Основания прав"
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
      <h4>Основания прав</h4>
      <label>
        Правообладатель
        <input name="holder" required maxLength={300} />
      </label>
      <label>
        Тип правообладателя
        <select name="kind">
          <option value="person">Человек</option>
          <option value="organization">Компания</option>
        </select>
      </label>
      <label>
        Основание
        <select name="basis">
          <option value="owned">Собственный ресурс</option>
          <option value="licensed">Лицензия</option>
        </select>
      </label>
      <label>
        Территории
        <input name="territory" required placeholder="IL, US или *" />
      </label>
      <label>
        Каналы
        <input name="channel" required placeholder="print, web или *" />
      </label>
      <label>
        Действует с<input name="from" type="date" required />
      </label>
      <label>
        Действует до
        <input name="until" type="date" required />
      </label>
      <label>
        <input name="ai" type="checkbox" />
        Использование AI разрешено
      </label>
      <label>
        Подтверждающий ресурс
        <select name="evidence">
          <option value="">Не приложен</option>
          {evidence.map((v) => (
            <option key={v.versionId} value={v.versionId}>
              {v.name}
            </option>
          ))}
        </select>
      </label>
      <button disabled={busy}>Сохранить новую версию прав</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
