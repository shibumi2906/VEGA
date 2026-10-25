import { useEffect, useRef, useState } from 'react';
import { creativeFormats, type CreativeFormat, type CreativeInput } from '@vega/domain/creative';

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
    formatRequirements: Object.fromEntries(
      input.formats.map((id) => [id, input.formatRequirements?.[id] || questions[id][1]]),
    ),
  }));
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const timed = input.formats.some((id) =>
    ['short_video', 'screenplay', 'director', 'audio_script', 'video_plan', 'storyboard'].includes(
      id,
    ),
  );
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
            : 'Мы предложили начальные ответы. Измените их под свою задачу — они попадут в задание модели.'}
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
              <strong>Для кого:</strong> {brief.audience}
              <br />
              <strong>Цель:</strong> {brief.goal}
              <br />
              <strong>Язык:</strong> {brief.locale} · <strong>Подача:</strong> {brief.style}
              {timed && (
                <>
                  <br />
                  <strong>Хронометраж:</strong> {brief.durationSeconds} секунд
                </>
              )}
            </p>
            <ul className="brief-review-list">
              {input.formats.map((id) => (
                <li key={id}>
                  <strong>{creativeFormats.find((f) => f.id === id)!.title}</strong>
                  <p>{brief.formatRequirements?.[id]}</p>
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
            <label>
              Кто будет смотреть или читать?
              <input
                required
                maxLength={2000}
                value={brief.audience}
                onChange={(e) => setBrief({ ...brief, audience: e.target.value })}
              />
            </label>
            <label>
              Что должно измениться после просмотра или чтения?
              <input
                required
                maxLength={2000}
                value={brief.goal}
                onChange={(e) => setBrief({ ...brief, goal: e.target.value })}
              />
            </label>
            {timed && (
              <label>
                Хронометраж аудио / видео, секунд
                <input
                  required
                  type="number"
                  min={5}
                  max={3600}
                  value={brief.durationSeconds}
                  onChange={(e) => setBrief({ ...brief, durationSeconds: Number(e.target.value) })}
                />
              </label>
            )}
            {input.formats.map((id) => (
              <fieldset key={id}>
                <legend>{creativeFormats.find((f) => f.id === id)!.title}</legend>
                <label>
                  {questions[id][0]}
                  <textarea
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
