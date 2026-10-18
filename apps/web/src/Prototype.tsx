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
        Перейти к содержимому
      </a>
      <header>
        <strong>VEGA</strong>
        <Tag type="blue">Кликабельный прототип</Tag>
        <Button kind="ghost" onClick={() => setArabic(!arabic)}>
          العربية / Русский
        </Button>
      </header>
      <nav aria-label="Этапы работы">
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
        <p className="notice">
          Демонстрационные данные. Изменения хранятся до обновления страницы; настоящих аккаунтов и
          генерации здесь нет.
        </p>
        {arabic && (
          <p>
            الضوء يرشدنا إلى المنزل. <bdi>VEGA 12 https://vega.test/path</bdi>
          </p>
        )}
        {error && (
          <InlineNotification
            kind="error"
            title="Действие не выполнено"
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
                setError('Укажите почту и пароль.');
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
            <p>Доступ только по приглашению администратора.</p>
            <Button type="submit">Войти в демо</Button>
          </form>
        )}
        {step === 1 && (
          <section className="cds--tile">
            <h2>{empty ? 'У вас пока нет проектов' : story.title}</h2>
            <p>Утверждающий: Лея. Состояние: в работе.</p>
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
            <p>Первый черновик использует предложенный канон. Утверждение выполняется отдельно.</p>
            <Button
              onClick={() =>
                seed.trim() ? next() : setError('Добавьте замысел перед созданием черновика.')
              }
            >
              Создать черновик
            </Button>
          </>
        )}
        {step === 3 && (
          <>
            <div className="editor">
              <aside aria-label="Сцены">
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
                <p role="status">Черновик изменён локально</p>
              </section>
            </div>
            <Button onClick={next}>Открыть режиссёрский сценарий</Button>
          </>
        )}
        {step === 4 && (
          <>
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Кадры">
              <table>
                <caption>Кадры первой сцены</caption>
                <thead>
                  <tr>
                    <th>Кадр</th>
                    <th>Камера</th>
                    <th>Действие и звук</th>
                    <th>Время</th>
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
                      <td>{shot.duration_ms / 1000} с</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Button onClick={next}>Подготовить выпуск</Button>
          </>
        )}
        {step === 5 && (
          <section className="cds--tile">
            <h2>{released ? 'Демонстрационный выпуск подготовлен' : 'Проверьте комплект'}</h2>
            <p>Полный сценарий, режиссёрский сценарий, вертикальная серия 90 секунд.</p>
            <p>В продукте выпуск доступен после утверждения уполномоченным участником.</p>
            <Button disabled={released} onClick={() => setReleased(true)}>
              Подготовить демо-комплект
            </Button>
            {released && (
              <p role="status">Показан результат прототипа. Файлы не экспортировались.</p>
            )}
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
              Назад
            </Button>
          )}
          <Button
            kind="ghost"
            onClick={() => setError('Пример временной ошибки. Введённый текст сохранён.')}
          >
            Показать ошибку
          </Button>
        </footer>
      </main>
    </div>
  );
}
