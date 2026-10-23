import { ui } from '@vega/i18n';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@carbon/react/es/components/Button/index.js';
import { InlineNotification } from '@carbon/react/es/components/Notification/Notification.js';
import Tag from '@carbon/react/es/components/Tag/Tag.js';
import TextArea from '@carbon/react/es/components/TextArea/index.js';
import TextInput from '@carbon/react/es/components/TextInput/index.js';
import story from '../../../tests/fixtures/story/universe.json';
import './prototype.scss';
const steps = ['Вход', 'Проекты', 'Замысел', 'Сценарий', 'Режиссёрский сценарий', 'Выпуск'];
export function Prototype() {
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const [seed, setSeed] = useState('Хранители маяка возвращают свет над соляным морем.');
  const [text, setText] = useState(story.scenes[0]?.text ?? '');
  const [released, setReleased] = useState(false);
  const [arabic, setArabic] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const empty = new URLSearchParams(location.search).get('state') === 'empty';
  useEffect(() => {
    heading.current?.focus();
  }, [step]);
  function next() {
    setError('');
    setStep((value) => Math.min(value + 1, 5));
  }
  return (
    <div className="vega-prototype" dir={arabic ? 'rtl' : 'ltr'} lang={arabic ? 'ar' : 'ru'}>
      <a className="skip" href="#main">
        {ui('ui.f35ba214e95d')}
      </a>
      <header>
        <strong>{ui('ui.60583739eb5c')}</strong>
        <Tag type="blue">{ui('ui.10aca4eaafd9')}</Tag>
        <Button kind="ghost" onClick={() => setArabic(!arabic)}>
          {ui('ui.20fa775a9e35')}
        </Button>
      </header>
      <nav aria-label={ui('ui.6854e57d65e8')}>
        <ol>
          {steps.map((label, index) => (
            <li key={label} aria-current={index === step ? 'step' : undefined}>
              {index + 1}. {label}
            </li>
          ))}
        </ol>
      </nav>
      <main id="main">
        <h1 ref={heading} tabIndex={-1}>
          {steps[step]}
        </h1>
        <p className="notice">{ui('ui.85da9f368eae')}</p>
        {arabic && (
          <p>
            {ui('ui.8f008cf97bbc')}
            <bdi>{ui('ui.28a4b4bb9aff')}</bdi>
          </p>
        )}
        {error && (
          <InlineNotification
            kind="error"
            title={ui('ui.7530f803ba06')}
            subtitle={error}
            onCloseButtonClick={() => setError('')}
          />
        )}
        {step === 0 && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              if (!String(form.get('email')).includes('@') || !form.get('password')) {
                setError(ui('ui.dc0dd044ad0a'));
                return;
              }
              next();
            }}
          >
            <TextInput
              id="email"
              name="email"
              type="email"
              labelText="Электронная почта"
              autoComplete="username"
              required
            />
            <TextInput
              id="password"
              name="password"
              type="password"
              labelText="Пароль"
              autoComplete="current-password"
              required
            />
            <p>{ui('ui.59bcd135a261')}</p>
            <Button type="submit">{ui('ui.3a25613910b9')}</Button>
          </form>
        )}
        {step === 1 && (
          <section className="cds--tile">
            <h2>{empty ? 'У вас пока нет проектов' : story.title}</h2>
            <p>{ui('ui.df0264ef2929')}</p>
            <Button onClick={next}>
              {empty ? 'Создать демонстрационный проект' : 'Открыть проект'}
            </Button>
          </section>
        )}
        {step === 2 && (
          <>
            <TextArea
              id="seed"
              labelText="Замысел"
              value={seed}
              onChange={(event) => setSeed(event.target.value)}
            />
            <p>{ui('ui.7197706a7ebc')}</p>
            <Button onClick={() => (seed.trim() ? next() : setError(ui('ui.f869fc1add52')))}>
              {ui('ui.d7a8cd7e5e5f')}
            </Button>
          </>
        )}
        {step === 3 && (
          <>
            <div className="editor">
              <aside aria-label={ui('ui.2a7fbe458460')}>
                {story.scenes.map((scene) => (
                  <p key={scene.id}>
                    {scene.number}. {scene.visual_only ? 'Без диалога' : 'Сигнал маяка'}
                  </p>
                ))}
              </aside>
              <section>
                <TextArea
                  id="script"
                  labelText="Текст первой сцены"
                  rows={10}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                />
                <p role="status">{ui('ui.1895db45b65a')}</p>
              </section>
            </div>
            <Button onClick={next}>{ui('ui.7b2f212bb4fc')}</Button>
          </>
        )}
        {step === 4 && (
          <>
            <div
              className="table-scroll"
              tabIndex={0}
              role="region"
              aria-label={ui('ui.57ea1e1aa7d9')}
            >
              <table>
                <caption>{ui('ui.da94bb018917')}</caption>
                <thead>
                  <tr>
                    <th>{ui('ui.0216bc169a55')}</th>
                    <th>{ui('ui.ac9b1450af7a')}</th>
                    <th>{ui('ui.577e30d4760f')}</th>
                    <th>{ui('ui.6711f073ab8b')}</th>
                  </tr>
                </thead>
                <tbody>
                  {story.shots.slice(0, 2).map((shot, index) => (
                    <tr key={shot.id}>
                      <td>{index + 1}</td>
                      <td>
                        {shot.camera.size} / {shot.camera.movement}
                      </td>
                      <td>
                        {text}
                        <br />
                        {shot.sound[0]?.text}
                      </td>
                      <td>
                        {shot.duration_ms / 1000}
                        {ui('ui.ddae8eb8bf21')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Button onClick={next}>{ui('ui.30f0de9e3070')}</Button>
          </>
        )}
        {step === 5 && (
          <section className="cds--tile">
            <h2>{released ? 'Демонстрационный выпуск подготовлен' : 'Проверьте комплект'}</h2>
            <p>{ui('ui.afe1e4577bf3')}</p>
            <p>{ui('ui.58942b8b717c')}</p>
            <Button disabled={released} onClick={() => setReleased(true)}>
              {ui('ui.f868dca56711')}
            </Button>
            {released && <p role="status">{ui('ui.19c3955c82fa')}</p>}
          </section>
        )}
        <footer>
          {step > 0 && (
            <Button
              kind="secondary"
              onClick={() => {
                setError('');
                setStep(step - 1);
              }}
            >
              {ui('ui.1a9fb1f3cf8e')}
            </Button>
          )}
          <Button kind="ghost" onClick={() => setError(ui('ui.fcc524ed3ed5'))}>
            {ui('ui.c298ceb169e8')}
          </Button>
        </footer>
      </main>
    </div>
  );
}
