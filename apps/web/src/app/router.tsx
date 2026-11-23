import { ui } from '@vega/i18n';
import { useEffect, useState, type ReactNode } from 'react';
import { ApiClient } from '@vega/api-client';
import type { MfaStatus, SessionInfo } from '@vega/contracts';
import { Button } from '@carbon/react/es/components/Button/index.js';
import { Form, Input, value } from '../features/auth/forms';
import { ProjectsScreen } from '../features/projects/ProjectsScreen';
import { OpenAiSettings } from '../features/admin/ai/OpenAiSettings';
import { InlineNotification } from '@carbon/react/es/components/Notification/Notification.js';
import '../prototype.scss';
import './security.css';
import './studio.css';

const api = new ApiClient(location.origin);
const entryToken = new URLSearchParams(location.hash.slice(1)).get('token') ?? '';
if (location.hash) history.replaceState(null, '', location.pathname + location.search);
type Device = { id: string; device_label: string; last_seen_at: string };
export function Router() {
  const [credentialProvider, setCredentialProvider] = useState<'openai' | 'gemini'>(
    new URLSearchParams(location.search).get('provider') === 'gemini' ? 'gemini' : 'openai',
  );
  const [tab, setTab] = useState<'security' | 'projects' | 'admin'>(
    new URLSearchParams(location.search).get('view') === 'admin'
      ? 'admin'
      : new URLSearchParams(location.search).get('view') === 'security' ||
          location.pathname.startsWith('/account/')
        ? 'security'
        : 'projects',
  );
  function navigate(next: 'security' | 'projects' | 'admin') {
    setTab(next);
    const url = new URL(location.href);
    url.searchParams.set('view', next);
    history.pushState(null, '', url);
  }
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
        text === ui('ui.f5006e3d3775')
          ? ui('ui.3bd0b440fd2a')
          : text === ui('ui.abf84a21b1dd')
            ? ui('ui.cdfb6bf36161')
            : ui('ui.5220e9a268cc'),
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
    <Input
      name="password"
      label={ui('ui.cb1a2074b3a0')}
      type="password"
      autoComplete="current-password"
    />
  );
  return (
    <div className="vega-prototype vega-security vega-shell" lang="ru">
      <a className="skip" href="#main">
        {ui('ui.f35ba214e95d')}
      </a>
      <header className="vega-app-header">
        <div className="vega-brand">
          <span className="vega-brand-mark" aria-hidden="true">
            V
          </span>
          <strong>
            VEGA<span>CREATIVE WORKSPACE</span>
          </strong>
        </div>
        {session && (
          <nav aria-label={ui('ui.66fd25705d28')}>
            <Button
              kind="ghost"
              aria-current={tab === 'security' ? 'page' : undefined}
              onClick={() => navigate('security')}
            >
              {ui('ui.aecc997d3bc7')}
            </Button>
            <Button
              kind="ghost"
              aria-current={tab === 'projects' ? 'page' : undefined}
              onClick={() => navigate('projects')}
            >
              {ui('ui.5029f02d0a94')}
            </Button>
            {(session.localWorkspace || session.role === 'admin') && (
              <Button
                kind="ghost"
                aria-current={tab === 'admin' ? 'page' : undefined}
                onClick={() => navigate('admin')}
              >
                {session.localWorkspace ? 'Настройки ИИ' : 'Администрирование'}
              </Button>
            )}
          </nav>
        )}
        <div className="vega-profile">
          <span className="vega-profile-avatar">{session ? 'A' : 'V'}</span>
          <span>
            {session?.localWorkspace
              ? 'Личная студия'
              : session?.role === 'admin'
                ? 'Администратор'
                : session
                  ? 'Участник'
                  : 'Творческая студия'}
          </span>
        </div>
      </header>
      <main
        id="main"
        className={session && tab === 'projects' ? 'vega-main-workspace' : 'vega-main-account'}
      >
        {session && (session.localWorkspace || session.role === 'admin') && tab === 'admin' ? (
          <>
            <nav aria-label="Провайдеры ИИ">
              <Button
                kind="ghost"
                aria-pressed={credentialProvider === 'openai'}
                onClick={() => setCredentialProvider('openai')}
              >
                OpenAI
              </Button>
              <Button
                kind="ghost"
                aria-pressed={credentialProvider === 'gemini'}
                onClick={() => setCredentialProvider('gemini')}
              >
                Gemini
              </Button>
            </nav>
            <OpenAiSettings
              key={session.userId + credentialProvider}
              csrf={session.csrfToken}
              provider={credentialProvider}
              localWorkspace={session.localWorkspace === true}
            />
          </>
        ) : session && tab === 'projects' ? (
          <ProjectsScreen session={session} />
        ) : (
          <>
            <h1>{session ? 'Аккаунт и безопасность' : 'Вход'}</h1>
            {loading && <p role="status">{ui('ui.3aa06053e978')}</p>}
            {error && (
              <InlineNotification
                kind="error"
                title={ui('ui.7530f803ba06')}
                subtitle={error}
                hideCloseButton
              />
            )}
            {message && <p role="status">{message}</p>}
            {!session && !loading && (
              <>
                <p>{ui('ui.2faf19f06af8')}</p>
                {form(
                  'Войти',
                  <>
                    <Input
                      name="email"
                      label={ui('ui.9738aeca2427')}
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
                      label={ui('ui.ba3355527ea6')}
                      type="password"
                      autoComplete="new-password"
                    />,
                    async (data) => {
                      await api.acceptInvitation({ token, password: value(data, 'newPassword') });
                      setMessage(ui('ui.90a3e6c92159'));
                    },
                  )}
                {path === '/account/reset' &&
                  form(
                    'Установить новый пароль',
                    <Input
                      name="resetPassword"
                      label={ui('ui.3e0ae919ee2b')}
                      type="password"
                      autoComplete="new-password"
                    />,
                    async (data) => {
                      await api.resetPassword({ token, password: value(data, 'resetPassword') });
                      setMessage(ui('ui.c6cbf90b7ffc'));
                    },
                  )}
                {form(
                  'Запросить восстановление пароля',
                  <Input name="resetEmail" label={ui('ui.564664cb8fca')} type="email" />,
                  async (data) => {
                    await api.requestPasswordReset({ email: value(data, 'resetEmail') });
                    setMessage(ui('ui.aaef5ee57048'));
                  },
                )}
              </>
            )}
            {session && mfa && (
              <>
                {(mfa.required || mfa.enabled) && (
                  <>
                    <p>
                      {ui('ui.006c834eebb0')}
                      {mfa.enabled ? 'включён' : 'не настроен'}.{' '}
                      {mfa.verified
                        ? 'Сессия подтверждена.'
                        : 'Требуется подтверждение для защищённых действий.'}
                    </p>
                    {!mfa.enabled &&
                      form(
                        'Настроить второй фактор',
                        <Input
                          name="enrollPassword"
                          label={ui('ui.109f8b3e8c85')}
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
                      <section aria-label={ui('ui.7b51ef5ca43c')}>
                        <p>{ui('ui.b9a55556e945')}</p>
                        <output aria-label={ui('ui.5d17dc84c175')}>{secret}</output>
                        {form(
                          'Подтвердить настройку MFA',
                          <Input
                            name="enrollCode"
                            label={ui('ui.9f8695027f63')}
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
                      <section aria-label={ui('ui.31d7828e1cdd')}>
                        <h2>{ui('ui.e0150621a9c5')}</h2>
                        <p>{ui('ui.ae752e695b01')}</p>
                        <pre>{codes.join('\n')}</pre>
                        <Button onClick={() => setCodes([])}>{ui('ui.5a7baf7c6a95')}</Button>
                      </section>
                    )}
                    {mfa.enabled &&
                      form(
                        'Подтвердить второй фактор',
                        <Input
                          name="challengeCode"
                          label={ui('ui.d9c01f4456c6')}
                          autoComplete="one-time-code"
                        />,
                        async (data) => {
                          await api.challengeMfa(
                            { code: value(data, 'challengeCode') },
                            session.csrfToken,
                          );
                          await refresh();
                          setMessage(ui('ui.7013fe2b9aa1'));
                        },
                      )}
                    <p>{ui('ui.afa31b73fa26')}</p>
                  </>
                )}
                {devices.length > 0 && (
                  <section>
                    <h2>{ui('ui.2e29ee032cc0')}</h2>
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
                            {ui('ui.eb5ac5eb1b48')}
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
                          label={ui('ui.d83e5a22c025')}
                          type="password"
                          autoComplete="current-password"
                        />
                        <Input
                          name="changePassword"
                          label={ui('ui.f104cf99dcdb')}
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
                        setMessage(ui('ui.d97cefe5edf1'));
                      },
                    )}
                    {form(
                      'Изменить почту',
                      <>
                        <Input name="newEmail" label={ui('ui.e325b01f7be9')} type="email" />
                        <Input
                          name="emailPassword"
                          label={ui('ui.7ce6aad40895')}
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
                        setMessage(ui('ui.11522c8bb53a'));
                      },
                    )}
                    {path === '/account/email_change' && (
                      <Button
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await api.confirmEmailChange({ token }, session.csrfToken);
                            await refresh();
                            setMessage(ui('ui.428ea212cfbd'));
                          })
                        }
                      >
                        {ui('ui.33793fd8f9bf')}
                      </Button>
                    )}
                    {!session.localWorkspace &&
                      session.role === 'admin' &&
                      form(
                        'Пригласить участника',
                        <Input name="inviteEmail" label={ui('ui.b7e8ca09e2ec')} type="email" />,
                        async (data) => {
                          await api.createInvitation(
                            { email: value(data, 'inviteEmail') },
                            session.csrfToken,
                          );
                          setMessage(ui('ui.d1dcd86c0c2c'));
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
                  {ui('ui.2cff23b2cc3a')}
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
