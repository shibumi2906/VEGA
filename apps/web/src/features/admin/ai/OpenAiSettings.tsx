import { useEffect, useRef, useState } from 'react';
import { textRequest } from '../../collaboration/TextWorkspace';
import { Button } from '@carbon/react/es/components/Button/index.js';

interface CredentialStatus {
  configured: boolean;
  version: number;
  updatedAt: string | null;
  storageAvailable: boolean;
  verification: 'not_checked';
}
function credentialError(error: unknown): string {
  const code = String(error);
  if (code.includes('MFA_'))
    return 'Подтвердите вход с помощью MFA в разделе «Аккаунт и безопасность», затем обновите статус.';
  if (code.includes('ADMIN_REQUIRED')) return 'Настройка доступна только администратору.';
  if (code.includes('AI_CREDENTIAL_VERSION_CONFLICT'))
    return 'Настройки изменил другой администратор. Обновите статус и повторите действие.';
  if (code.includes('OPENAI_API_KEY_INVALID'))
    return 'Проверьте API-ключ: он должен начинаться с sk- и не содержать пробелов внутри.';
  if (code.includes('AI_CREDENTIAL_STORAGE_UNAVAILABLE'))
    return 'Защищённое хранилище ключей на сервере не настроено.';
  return 'Не удалось обновить настройки OpenAI. Проверьте соединение и обновите статус.';
}
export function OpenAiSettings({ csrf }: { csrf: string }) {
  const path = '/v1/admin/ai/openai-key';
  const [status, setStatus] = useState<CredentialStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const [removing, setRemoving] = useState(false);
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await work();
    } catch (e) {
      setError(credentialError(e));
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    setStatus(await textRequest(path, csrf));
    setRemoving(false);
  }
  useEffect(() => {
    void run(refresh);
  }, []);
  return (
    <section className="vega-ai-settings" aria-label="Настройки OpenAI">
      <h1>Администрирование</h1>
      <h2>OpenAI</h2>
      <p>
        Ключ используется сервером для доступа к API вашей организации. Сохранённый ключ не
        отображается.
      </p>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <p role="status">
        {status
          ? status.configured
            ? 'API-ключ сохранён. Доступ к OpenAI ещё не проверен.'
            : 'API-ключ не задан.'
          : 'Статус ключа не загружен.'}
      </p>
      {status?.updatedAt && (
        <p>Последнее изменение: {new Date(status.updatedAt).toLocaleString('ru-RU')}</p>
      )}
      {status && !status.storageAvailable && (
        <p role="alert">
          Защищённое хранилище на сервере недоступно. Сохранение нового ключа отключено.
        </p>
      )}
      <Button kind="secondary" type="button" disabled={busy} onClick={() => void run(refresh)}>
        Обновить статус
      </Button>
      <form
        aria-label="API-ключ OpenAI"
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault();
          const key = input.current?.value.trim() ?? '';
          if (input.current) input.current.value = '';
          if (!status || busy) return;
          void run(async () => {
            setStatus(
              await textRequest(path, csrf, { apiKey: key, expectedVersion: status.version }),
            );
            setRemoving(false);
            setMessage(
              'Ключ сохранён. Доступ к модели и участие в бесплатной программе ещё не проверены.',
            );
          });
        }}
      >
        <fieldset disabled={busy || !status?.storageAvailable}>
          <legend>{status?.configured ? 'Заменить API-ключ' : 'Добавить API-ключ'}</legend>
          <label htmlFor="openai-api-key">OPENAI_API_KEY</label>
          <input
            ref={input}
            id="openai-api-key"
            type="password"
            autoComplete="new-password"
            spellCheck={false}
            autoCapitalize="none"
            required
            maxLength={1024}
            placeholder="sk-…"
            aria-describedby="openai-key-help"
          />
          <p id="openai-key-help">
            Вставьте новый ключ. После отправки поле очищается; для замены вставьте другой ключ.
          </p>
          <Button type="submit">
            {status?.configured ? 'Сохранить новый ключ' : 'Сохранить ключ'}
          </Button>
        </fieldset>
      </form>
      {status?.configured && (
        <>
          {!removing ? (
            <Button
              kind="danger--tertiary"
              type="button"
              disabled={busy}
              onClick={() => setRemoving(true)}
            >
              Удалить ключ
            </Button>
          ) : (
            <div role="group" aria-label="Подтверждение удаления ключа">
              <p>Удалить сохранённый ключ из VEGA? Отозвать сам ключ можно в кабинете OpenAI.</p>
              <Button
                kind="danger"
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    setStatus(
                      await textRequest(path + '/remove', csrf, {
                        expectedVersion: status.version,
                      }),
                    );
                    setRemoving(false);
                    setMessage('Ключ удалён из VEGA.');
                  })
                }
              >
                Подтвердить удаление
              </Button>
              <Button
                kind="secondary"
                type="button"
                disabled={busy}
                onClick={() => setRemoving(false)}
              >
                Отмена
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
