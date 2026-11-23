import { useEffect, useRef, useState } from 'react';
import {
  creativeFormats,
  creativeTimedFormats,
  creativeFormatPreferences,
  type CreativeFormat,
  type CreativeInput,
} from '@vega/domain/creative';

const questions: Record<CreativeFormat, [string, string]> = {
  short_video: [
    'Где выйдет ролик и как его снимать?',
    'Reels / Shorts, один ведущий, вертикальная съёмка; точная речь, кадры и титры.',
  ],
  screenplay: [
    'Какой объём и жанр сценария?',
    'Короткая законченная сценка, 1–2 сцены, два персонажа; действия и диалоги.',
  ],
  director: [
    'На какую постановку рассчитываем?',
    'Одна локация, один ведущий; покадровый план с хронометражем, камерой и звуком.',
  ],
  book: [
    'Для кого книга и какой должна быть первая глава?',
    'План из 8 глав и первая глава примерно 800 слов. На этом этапе — текст, не целая книга.',
  ],
  comic: [
    'Сколько страниц и панелей нужно?',
    '2 страницы по 3 панели; для каждой — композиция, действие, реплики и подписи. Текст без рисунков.',
  ],
  storyboard: [
    'Сколько кадров нужно описать?',
    '8 кадров с композицией, движением, длительностью и переходами. Текст без изображений.',
  ],
  education: [
    'Что ученик должен освоить и за какое время?',
    'Занятие на 15 минут для начинающих: объяснение, 5 заданий и отдельные ответы с разбором.',
  ],
  interactive: [
    'Какой объём ветвления нужен?',
    '6 узлов, 2 выбора в ключевых узлах и 2 достижимых окончания; условия и последствия.',
  ],
  visual_brief: [
    'Какие изображения нужно подготовить?',
    'Общая стилистика и 3 подробных задания: обложка, основная иллюстрация, финальная карточка. Без готовых изображений.',
  ],
  audio_script: [
    'Какой звук и сколько голосов?',
    'Один диктор; полный текст озвучки, паузы, музыкальные и звуковые подсказки. Без аудиофайла.',
  ],
  video_plan: [
    'Как будет устроено видео?',
    'Вертикальное видео с ведущим и простой графикой; монтажный план, речь, звук и субтитры. Без готового видеофайла.',
  ],
  product: [
    'Какой продукт и для какого использования?',
    'Концепция цифровой памятки: состав, готовые тексты и требования к оформлению.',
  ],
};

export function CreativeBriefDialog({
  input,
  onClose,
  onConfirm,
}: {
  input: CreativeInput;
  onClose: () => void;
  onConfirm: (input: CreativeInput) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [review, setReview] = useState(false);
  const [brief, setBrief] = useState<CreativeInput>(() => ({
    ...input,
    formatPreferences: Object.fromEntries(
      input.formats.map((id) => {
        const effective = creativeFormatPreferences(input, id);
        return [
          id,
          {
            audience: effective.audience,
            goal: effective.goal,
            style: effective.style,
            ...(creativeTimedFormats.includes(id)
              ? { durationSeconds: effective.durationSeconds }
              : {}),
          },
        ];
      }),
    ),
    formatRequirements: Object.fromEntries(
      input.formats.map((id) => [id, input.formatRequirements?.[id] || questions[id][1]]),
    ),
  }));
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="creative-brief-dialog"
      aria-labelledby="brief-title"
      onCancel={onClose}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (review) onConfirm(brief);
          else {
            setReview(true);
            dialog.current?.scrollTo(0, 0);
          }
        }}
      >
        <div className="brief-dialog-heading">
          <span className="vega-eyebrow">{review ? '02 / Задание' : '01 / Уточнения'}</span>
          <button type="button" aria-label="Закрыть уточнения" onClick={onClose}>
            ×
          </button>
        </div>
        <h2 id="brief-title">{review ? 'Что будет создано' : 'Давайте уточним задумку'}</h2>
        <p>
          {review
            ? 'Проверьте объём перед запуском. На этом этапе создаются текстовые материалы; изображения, аудио и видео не генерируются.'
            : 'У каждого формата свои ответы и хронометраж. Измените начальные значения под свою задачу — они попадут в задание модели.'}
        </p>
        <div className="brief-topic">{brief.topic}</div>
        {!!brief.sourceText && (
          <details className="brief-sources">
            <summary>
              Исходные материалы: {brief.sourceText.length.toLocaleString('ru')} символов
            </summary>
            <pre>{brief.sourceText}</pre>
          </details>
        )}
        {review ? (
          <>
            <p>
              <strong>Язык:</strong> {brief.locale}
            </p>
            <ul className="brief-review-list">
              {input.formats.map((id) => (
                <li key={id}>
                  <strong>{creativeFormats.find((f) => f.id === id)!.title}</strong>
                  <p>{brief.formatRequirements?.[id]}</p>
                  <p>
                    Для кого: {creativeFormatPreferences(brief, id).audience}
                    <br />
                    Цель: {creativeFormatPreferences(brief, id).goal}
                    <br />
                    Подача: {creativeFormatPreferences(brief, id).style}
                  </p>
                  {creativeTimedFormats.includes(id) && (
                    <p>
                      Хронометраж: {creativeFormatPreferences(brief, id).durationSeconds} секунд
                    </p>
                  )}
                </li>
              ))}
            </ul>
            <p className="vega-notice">
              Актуальные факты и источники автоматически не проверяются. Расход учитывается в общем
              суточном лимите 200 000 токенов.
            </p>
          </>
        ) : (
          <>
            {input.formats.map((id) => (
              <fieldset key={id}>
                <legend>{creativeFormats.find((f) => f.id === id)!.title}</legend>
                {(['audience', 'goal', 'style'] as const).map((key) => (
                  <label key={key}>
                    {
                      {
                        audience: 'Кто будет смотреть или читать?',
                        goal: 'Что должно измениться после просмотра или чтения?',
                        style: 'Какой стиль и подача нужны?',
                      }[key]
                    }
                    <input
                      required
                      maxLength={2000}
                      value={creativeFormatPreferences(brief, id)[key]}
                      onChange={(e) =>
                        setBrief({
                          ...brief,
                          formatPreferences: {
                            ...brief.formatPreferences,
                            [id]: { ...brief.formatPreferences?.[id], [key]: e.target.value },
                          },
                        })
                      }
                    />
                  </label>
                ))}
                {creativeTimedFormats.includes(id) && (
                  <label>
                    Хронометраж, секунд
                    <input
                      required
                      type="number"
                      min={5}
                      max={3600}
                      value={creativeFormatPreferences(brief, id).durationSeconds}
                      onChange={(e) =>
                        setBrief({
                          ...brief,
                          formatPreferences: {
                            ...brief.formatPreferences,
                            [id]: {
                              ...brief.formatPreferences?.[id],
                              durationSeconds: Number(e.target.value),
                            },
                          },
                        })
                      }
                    />
                  </label>
                )}

                <label>
                  {questions[id][0]}
                  <textarea
                    aria-label={questions[id][0]}
                    required
                    rows={3}
                    maxLength={2000}
                    value={brief.formatRequirements?.[id] ?? ''}
                    onChange={(e) =>
                      setBrief({
                        ...brief,
                        formatRequirements: { ...brief.formatRequirements, [id]: e.target.value },
                      })
                    }
                  />
                </label>
              </fieldset>
            ))}
          </>
        )}
        <div className="brief-dialog-actions">
          <button type="button" onClick={() => (review ? setReview(false) : onClose())}>
            {review ? 'Назад к ответам' : 'Вернуться к теме'}
          </button>
          <button type="submit" className="vega-primary">
            {review ? 'Подтвердить и создать тексты' : 'Посмотреть задание'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
