import { useEffect, useState } from 'react';
import { serialRules, type CreativeInput } from '@vega/domain/creative';
import { textRequest } from '../collaboration/TextWorkspace';

export function SerialTaskFields({
  projectId,
  csrf,
  input,
  onChange,
  onAttachSource,
  sourceBusy = false,
}: {
  projectId: string;
  csrf: string;
  input: CreativeInput;
  onChange: (input: CreativeInput) => void;
  onAttachSource?: () => void;
  sourceBusy?: boolean;
}) {
  const [series, setSeries] = useState<{ id: string; name: string }[]>([]);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const active = input.taskKind === 'serial';
  const base = `/v1/projects/${projectId}/creative/series`;
  useEffect(() => {
    if (active)
      void textRequest(base, csrf)
        .then(setSeries)
        .catch(() => setError('Не удалось загрузить сериалы.'));
  }, [active, projectId]);
  return (
    <fieldset className="creative-details">
      <legend>Тип задачи</legend>
      <label>
        Произведение
        <select
          aria-label="Произведение"
          value={input.taskKind ?? 'single'}
          onChange={(e) => {
            const { serial: _serial, ...rest } = input;
            void _serial;
            onChange(
              e.target.value === 'single'
                ? { ...rest, taskKind: 'single' }
                : {
                    ...input,
                    taskKind: 'serial',
                    serial: { seriesId: '', branch: 'main', season: 1, episode: 1, storyTime: 1 },
                  },
            );
          }}
        >
          <option value="single">Отдельное произведение</option>
          <option value="serial">Сериал</option>
        </select>
      </label>
      {active && input.serial && (
        <>
          {onAttachSource && (
            <div>
              <button type="button" disabled={sourceBusy} onClick={onAttachSource}>
                Прикрепить PDF или другой файл к заданию сериала
              </button>
              <p>
                Сценарий, описание мира или персонажей: PDF, DOCX, TXT, MD. После загрузки проверьте
                текст и нажмите «Добавить текст к заданию». Материалы будут использованы при
                создании текущей серии.
              </p>
              {sourceBusy && (
                <p role="status">
                  Файл обрабатывается. Распознавание PDF-скана может занять несколько минут.
                </p>
              )}
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          <label>
            Сериал
            <select
              required
              aria-label="Сериал"
              value={input.serial.seriesId}
              onChange={(e) =>
                onChange({ ...input, serial: { ...input.serial!, seriesId: e.target.value } })
              }
            >
              <option value="">Выберите сериал</option>
              {series.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Название нового сериала
            <input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
          </label>
          <button
            type="button"
            disabled={!name.trim()}
            onClick={() =>
              void textRequest(base, csrf, { name })
                .then((items) => {
                  setSeries(items);
                  setName('');
                })
                .catch(() => setError('Не удалось создать сериал. Проверьте права проекта.'))
            }
          >
            Добавить сериал
          </button>
          <div className="creative-preferences">
            <label>
              Ветка
              <input
                required
                value={input.serial.branch}
                maxLength={80}
                onChange={(e) =>
                  onChange({ ...input, serial: { ...input.serial!, branch: e.target.value } })
                }
              />
            </label>
            {(['season', 'episode', 'storyTime'] as const).map((key, i) => (
              <label key={key}>
                {['Сезон', 'Серия', 'Время события (порядковое число)'][i]}
                <input
                  type="number"
                  required
                  min={key === 'storyTime' ? undefined : 1}
                  max={key === 'season' ? 999 : key === 'episode' ? 9999 : undefined}
                  value={input.serial![key]}
                  onChange={(e) =>
                    onChange({
                      ...input,
                      serial: { ...input.serial!, [key]: Number(e.target.value) },
                    })
                  }
                />
              </label>
            ))}
          </div>
          <details>
            <summary>Правила сериала</summary>
            <ul>
              {serialRules.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </details>
        </>
      )}
      <label>
        <input
          type="checkbox"
          checked={input.useExperience !== false}
          onChange={(e) => onChange({ ...input, useExperience: e.target.checked })}
        />
        Учитывать подтверждённый редакторский опыт
      </label>
    </fieldset>
  );
}
