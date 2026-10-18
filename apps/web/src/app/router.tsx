import { useEffect, useState, type ReactNode } from 'react';
import { ApiClient } from '@vega/api-client';
import type { MfaStatus, SessionInfo } from '@vega/contracts';
import { Button } from '@carbon/react/es/components/Button/index.js';
import { Form, Input, value } from '../features/auth/forms';
import { ProjectsScreen } from '../features/projects/ProjectsScreen';
import { InlineNotification } from '@carbon/react/es/components/Notification/Notification.js';
import '../prototype.scss';
import './security.css';

const api = new ApiClient(location.origin);
const entryToken = new URLSearchParams(location.hash.slice(1)).get('token') ?? '';
if (location.hash) history.replaceState(null, '', location.pathname + location.search);
type Device = { id: string; device_label: string; last_seen_at: string };
export function Router() {
  const [tab, setTab] = useState<'security' | 'projects'>(
    new URLSearchParams(location.search).has('project') ? 'projects' : 'security',
  );
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [mfa, setMfa] = useState<MfaStatus | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true);
  const [message, setMessage] = useState(''),
    [error, setError] = useState('');
  const [secret, setSecret] = useState(''),
    [codes, setCodes] = useState<string[]>([]);
  const [token] = useState(entryToken);
  const path = location.pathname;
  async function refresh() {
    const current = await api.getSession();
    setSession(current);
    const status = await api.mfaStatus();
    setMfa(status);
    if ((!status.enabled && !status.required) || status.verified) {
      const result = (await api.listSessions()) as { items: Device[] };
      setDevices(result.items);
    } else setDevices([]);
  }
  useEffect(() => {
    void refresh()
      .catch(() => setSession(null))
      .finally(() => setLoading(false));
  }, []);
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await work();
    } catch (failure) {
      const text = failure instanceof Error ? failure.message : '';
      setError(
        text === 'HTTP 410'
          ? 'Ссылка недействительна или истекла. Запросите новую ссылку у администратора; для пароля используйте восстановление ниже.'
          : text === 'HTTP 429'
            ? 'Слишком много попыток. Повторите позже.'
            : 'Не удалось выполнить действие. Проверьте данные и подтверждение второго фактора.',
      );
    } finally {
      setBusy(false);
    }
  }
  const form = (title: string, children: ReactNode, work: (data: FormData) => Promise<void>) => (
    <Form title={title} busy={busy} submit={(data) => run(() => work(data))}>
      {children}
    </Form>
  );
  const passwordInput = (
    <Input name="password" label="Пароль" type="password" autoComplete="current-password" />
  );
  return (
    <div className="vega-prototype vega-security" lang="ru">
      <a className="skip" href="#main">
        Перейти к содержимому
      </a>
      <header>
        <strong>VEGA</strong>
        <span>Безопасность аккаунта</span>
      </header>
      <main id="main">
        {session && (
          <nav aria-label="Разделы приложения">
            <Button kind="ghost" onClick={() => setTab('security')}>
              Аккаунт
            </Button>
            <Button kind="ghost" onClick={() => setTab('projects')}>
              Проекты
            </Button>
          </nav>
        )}
        {session && tab === 'projects' ? (
          <ProjectsScreen session={session} />
        ) : (
          <>
            <h1>{session ? 'Аккаунт и безопасность' : 'Вход'}</h1>
            {loading && <p role="status">Проверка сессии…</p>}
            {error && (
              <InlineNotification
                kind="error"
                title="Действие не выполнено"
                subtitle={error}
                hideCloseButton
              />
            )}
            {message && <p role="status">{message}</p>}
            {!session && !loading && (
              <>
                <p>VEGA доступна только по приглашению администратора.</p>
                {form(
                  'Войти',
                  <>
                    <Input
                      name="email"
                      label="Электронная почта"
                      type="email"
                      autoComplete="username"
                    />
                    {passwordInput}
                  </>,
                  async (data) => {
                    await api.login({
                      email: value(data, 'email'),
                      password: value(data, 'password'),
                      device: navigator.userAgent.slice(0, 100),
                    });
                    await refresh();
                  },
                )}
                {(path === '/account/invite' || path === '/account/bootstrap') &&
                  form(
                    'Принять приглашение',
                    <Input
                      name="newPassword"
                      label="Новый пароль (не менее 12 символов)"
                      type="password"
                      autoComplete="new-password"
                    />,
                    async (data) => {
                      await api.acceptInvitation({ token, password: value(data, 'newPassword') });
                      setMessage('Приглашение принято. Войдите с новым паролем.');
                    },
                  )}
                {path === '/account/reset' &&
                  form(
                    'Установить новый пароль',
                    <Input
                      name="resetPassword"
                      label="Новый пароль для восстановления"
                      type="password"
                      autoComplete="new-password"
                    />,
                    async (data) => {
                      await api.resetPassword({ token, password: value(data, 'resetPassword') });
                      setMessage('Пароль восстановлен. Войдите снова. Второй фактор сохранён.');
                    },
                  )}
                {form(
                  'Запросить восстановление пароля',
                  <Input name="resetEmail" label="Почта для восстановления" type="email" />,
                  async (data) => {
                    await api.requestPasswordReset({ email: value(data, 'resetEmail') });
                    setMessage('Если аккаунт допускает восстановление, письмо будет отправлено.');
                  },
                )}
              </>
            )}
            {session && mfa && (
              <>
                <p>
                  Второй фактор: {mfa.enabled ? 'включён' : 'не настроен'}.{' '}
                  {mfa.verified
                    ? 'Сессия подтверждена.'
                    : 'Требуется подтверждение для защищённых действий.'}
                </p>
                {!mfa.enabled &&
                  form(
                    'Настроить второй фактор',
                    <Input
                      name="enrollPassword"
                      label="Текущий пароль для настройки MFA"
                      type="password"
                      autoComplete="current-password"
                    />,
                    async (data) => {
                      const result = await api.enrollMfa(
                        { password: value(data, 'enrollPassword') },
                        session.csrfToken,
                      );
                      setSecret(result.secret);
                    },
                  )}
                {secret && (
                  <section aria-label="Настройка приложения аутентификации">
                    <p>
                      Введите этот ключ в приложение аутентификации: TOTP, 6 цифр, SHA1, 30 секунд.
                    </p>
                    <output aria-label="Ключ настройки MFA">{secret}</output>
                    {form(
                      'Подтвердить настройку MFA',
                      <Input
                        name="enrollCode"
                        label="Код из приложения"
                        autoComplete="one-time-code"
                      />,
                      async (data) => {
                        const result = await api.confirmMfa(
                          { code: value(data, 'enrollCode') },
                          session.csrfToken,
                        );
                        setSecret('');
                        setCodes(result.recoveryCodes);
                        await refresh();
                      },
                    )}
                  </section>
                )}
                {codes.length > 0 && (
                  <section aria-label="Резервные коды">
                    <h2>Сохраните резервные коды</h2>
                    <p>Каждый код используется один раз. Повторно увидеть коды нельзя.</p>
                    <pre>{codes.join('\n')}</pre>
                    <Button onClick={() => setCodes([])}>Я сохранил коды</Button>
                  </section>
                )}
                {mfa.enabled &&
                  form(
                    'Подтвердить второй фактор',
                    <Input
                      name="challengeCode"
                      label="Код MFA или резервный код"
                      autoComplete="one-time-code"
                    />,
                    async (data) => {
                      await api.challengeMfa(
                        { code: value(data, 'challengeCode') },
                        session.csrfToken,
                      );
                      await refresh();
                      setMessage(
                        'Второй фактор подтверждён. Административное подтверждение действует 5 минут.',
                      );
                    },
                  )}
                <p>
                  Если приложение и резервные коды потеряны, обратитесь к оператору компании для
                  отдельной проверки личности. Сброс пароля второй фактор не снимает.
                </p>
                {devices.length > 0 && (
                  <section>
                    <h2>Устройства</h2>
                    <ul>
                      {devices.map((device) => (
                        <li key={device.id}>
                          {device.device_label} —{' '}
                          {new Date(device.last_seen_at).toLocaleString('ru')}{' '}
                          <Button
                            kind="ghost"
                            onClick={() =>
                              void run(async () => {
                                await api.revokeSession(device.id, session.csrfToken);
                                await refresh();
                              })
                            }
                          >
                            Отключить устройство
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {(!mfa.required || mfa.verified) && (
                  <>
                    {form(
                      'Изменить пароль',
                      <>
                        <Input
                          name="currentPassword"
                          label="Текущий пароль"
                          type="password"
                          autoComplete="current-password"
                        />
                        <Input
                          name="changePassword"
                          label="Новый пароль"
                          type="password"
                          autoComplete="new-password"
                        />
                      </>,
                      async (data) => {
                        await api.changePassword(
                          {
                            currentPassword: value(data, 'currentPassword'),
                            password: value(data, 'changePassword'),
                          },
                          session.csrfToken,
                        );
                        await refresh();
                        setMessage('Пароль изменён. Другие устройства отключены.');
                      },
                    )}
                    {form(
                      'Изменить почту',
                      <>
                        <Input name="newEmail" label="Новая почта" type="email" />
                        <Input
                          name="emailPassword"
                          label="Пароль для изменения почты"
                          type="password"
                          autoComplete="current-password"
                        />
                      </>,
                      async (data) => {
                        await api.requestEmailChange(
                          {
                            email: value(data, 'newEmail'),
                            currentPassword: value(data, 'emailPassword'),
                          },
                          session.csrfToken,
                        );
                        setMessage('Подтвердите новую почту по ссылке из письма.');
                      },
                    )}
                    {path === '/account/email_change' && (
                      <Button
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await api.confirmEmailChange({ token }, session.csrfToken);
                            await refresh();
                            setMessage('Почта подтверждена.');
                          })
                        }
                      >
                        Подтвердить новую почту
                      </Button>
                    )}
                    {session.role === 'admin' &&
                      form(
                        'Пригласить участника',
                        <Input name="inviteEmail" label="Почта приглашённого" type="email" />,
                        async (data) => {
                          await api.createInvitation(
                            { email: value(data, 'inviteEmail') },
                            session.csrfToken,
                          );
                          setMessage('Приглашение отправлено.');
                        },
                      )}
                  </>
                )}
                <Button
                  disabled={busy}
                  kind="secondary"
                  onClick={() =>
                    void run(async () => {
                      await api.logoutAll({}, session.csrfToken);
                      await clearRecent();
                      setSession(null);
                      setMfa(null);
                      setSecret('');
                      setCodes([]);
                      setDevices([]);
                    })
                  }
                >
                  Выйти на всех устройствах
                </Button>
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
import { clearRecent } from '@vega/editor';
