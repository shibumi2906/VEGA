import { useEffect, useRef, useState } from 'react';
import { textRequest } from '../../collaboration/TextWorkspace';
import { Button } from '@carbon/react/es/components/Button/index.js';

interface CredentialStatus {
  configured: boolean;
  version: number;
  updatedAt: string | null;
  storageAvailable: boolean;
  verification: 'not_checked';
  projectId?: string | null;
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
export function OpenAiSettings({
  csrf,
  provider = 'openai',
  localWorkspace = false,
}: {
  csrf: string;
  provider?: 'openai' | 'gemini';
  localWorkspace?: boolean;
}) {
  const gemini = provider === 'gemini';
  const needsProject = gemini && !localWorkspace;
  const name = gemini ? 'Gemini' : 'OpenAI';
  const path = '/v1/admin/ai/' + provider + '-key';
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [projectId, setProject] = useState('');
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
      setError(
        String(e).includes('GEMINI_API_KEY_INVALID')
          ? 'Проверьте ключ Gemini и вставьте его целиком.'
          : gemini && !/MFA_|ADMIN_REQUIRED|AI_CREDENTIAL_/.test(String(e))
            ? 'Не удалось обновить настройки Gemini. Проверьте доступ к проекту и обновите статус.'
            : credentialError(e),
      );
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    const next = (await textRequest(path, csrf)) as CredentialStatus;
    setStatus(next);
    if (needsProject) {
      const { items } = (await textRequest('/v1/projects', csrf)) as {
        items: { id: string; name: string; status: string }[];
      };
      const active = items.filter((project) => project.status === 'active');
      setProjects(active);
      const selected = next.projectId ?? new URLSearchParams(location.search).get('project');
      setProject(
        active.find((project) => project.id === selected)?.id ??
          (active.length === 1 ? active[0]!.id : ''),
      );
    }
    setRemoving(false);
  }
  useEffect(() => {
    void run(refresh);
  }, []);
  return (
    <section className="vega-ai-settings" aria-label={`Настройки ${name}`}>
      <h1>{localWorkspace ? 'Настройки ИИ' : 'Администрирование'}</h1>
      <h2>{gemini ? 'Gemini · Nano Banana 2' : name}</h2>
      <p>
        Ключ используется сервером для доступа к API вашей организации. Сохранённый ключ не
        отображается.
      </p>
      {!gemini && error && <p role="alert">{error}</p>}
      {!gemini && message && <p role="status">{message}</p>}
      <p role="status">
        {status
          ? status.configured
            ? `API-ключ сохранён. Доступ к ${name} ещё не проверен.`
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
        aria-label={`API-ключ ${name}`}
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault();
          const key = input.current?.value.trim() ?? '';
          if (!gemini && input.current) input.current.value = '';
          if (!status || busy) return;
          void run(async () => {
            setStatus(
              await textRequest(path, csrf, {
                apiKey: key,
                expectedVersion: status.version,
                ...(needsProject ? { projectId } : {}),
              }),
            );
            if (input.current) input.current.value = '';
            setRemoving(false);
            setMessage(
              needsProject
                ? `Ключ Gemini сохранён для проекта «${projects.find((project) => project.id === projectId)?.name ?? projectId}». Проверить доступ можно при первой генерации в визуальной студии.`
                : gemini
                  ? 'Ключ Gemini сохранён для всех проектов личной студии.'
                  : 'Ключ сохранён. Доступ к модели и участие в бесплатной программе ещё не проверены.',
            );
          });
        }}
      >
        <fieldset disabled={busy || !status?.storageAvailable}>
          <legend>{status?.configured ? 'Заменить API-ключ' : 'Добавить API-ключ'}</legend>
          {needsProject && (
            <label>
              Проект для генерации
              <select
                value={projectId}
                onChange={(event) => setProject(event.target.value)}
                required
              >
                <option value="">Выберите активный проект</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {needsProject && (
            <p>
              Для проекта без бюджета VEGA установит лимит $1.25. При сохранении администратор
              получит право запускать ИИ в выбранном проекте.
            </p>
          )}
          <label htmlFor={provider + '-api-key'}>
            {gemini ? 'Ключ Gemini API' : 'OPENAI_API_KEY'}
          </label>
          <input
            ref={input}
            id={provider + '-api-key'}
            type="password"
            autoComplete="new-password"
            spellCheck={false}
            autoCapitalize="none"
            required
            maxLength={1024}
            placeholder={gemini ? undefined : 'sk-…'}
            aria-describedby={provider + '-key-help'}
          />
          <p id={provider + '-key-help'}>
            {gemini
              ? 'Поле очистится после успешного сохранения.'
              : 'Поле очищается после отправки. Для замены вставьте другой ключ.'}
          </p>
          <Button type="submit" disabled={needsProject && !projectId}>
            {gemini
              ? status?.configured
                ? 'Заменить ключ Gemini'
                : 'Сохранить ключ Gemini'
              : status?.configured
                ? 'Сохранить новый ключ'
                : 'Сохранить ключ'}
          </Button>
        </fieldset>
        {gemini && error && <p role="alert">{error}</p>}
        {gemini && message && <p role="status">{message}</p>}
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
              <p>Удалить сохранённый ключ из VEGA? Отозвать сам ключ можно в кабинете {name}.</p>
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
