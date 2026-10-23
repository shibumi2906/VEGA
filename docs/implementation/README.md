# Как выполнять этапы VEGA

Актуальный каталог — [документ 21](../21_Пошаговая_реализация.md), техническое основание — [документ 19](../19_Техническая_спецификация.md), файловая структура — [документ 20](../20_Файловая_структура.md).

Актуальный [аудит согласованности 1–60](../../reviews/implementation/consistency-1-60.md) дополняет исторические отчёты. В нём зафиксированы исправленные стыки и открытая интеграция rich/nested редактора с общим working_document. `verified` отдельных технических профилей не означает, что эта интеграция уже завершена.

Диапазон 61–70: [итог реализации и проверок](../../reviews/implementation/61-70.md). Локальная схема 44; для import/OCR нужен image `vega-converter:local`, собираемый командой `docker build -f infra/containers/converter.Dockerfile -t vega-converter:local .`. Runtime без сети, read-only/nonroot; фактические версии, hashes моделей и digest образа сохранены в evidence диапазона.

Диапазон 71–80: [итог реализации и проверок](../../reviews/implementation/71-80.md). Схема после диапазона — 50. Экспорт DOCX/RTF/TXT/JSON/PDF/CSV работает через immutable jobs; AI — явно обозначенный local Fake с бюджетным журналом, proposals и полным scene/chunk plan. Для запуска нужны отдельные grants `works.export`/`ai.run`; маршруты и лимиты задаёт администратор с MFA. Реальные AI вызовы не включены.

Диапазон 81–90: [итог реализации и проверок](../../reviews/implementation/81-90.md). Актуальная локальная схема 58. Общий batch связывает screenplay→director, сохраняет один quote/key и стабильные IDs заданий. Режиссура — local deterministic Fake (нулевая synthetic price), точная source revision, immutable proposals/DTO, таблица и DOCX/PDF/JSON/CSV. Новые форматы имеют versioned profile/mandate, mapping и event-driven impact; их генераторы будущих этапов остаются недоступными. Для director generation администратор включает `director.plan-fake-1`; `ai.run` и `works.export` остаются отдельными grants. `worker:once` обрабатывает batch dependencies и revision outbox/impact, не переписывая approved текст.

Использовать уже имеющиеся инструменты, установленные зависимости, скрипты и результаты предыдущих этапов. Перед созданием нового механизма проверить существующий. Переустановка или замена нужна только при конкретной несовместимости/нехватке, а не при начале следующего этапа (указание пользователя от 17 октября 2026 года).

Диапазон 91–100: [итог реализации и проверок](../../reviews/implementation/91-100.md). Локальная схема 65. Выборочные impact decisions создают proposed branches и canon snapshots, экранные и книжные адаптации используют общий chunk/quote/budget/proposal pipeline. Принятие proposal атомарно обновляет exact revision mapping. Книга имеет ручную рукопись, отдельное chapter approval и async EPUB/DOCX/PDF. Визуальная библия, PNG operation stack/masks, Fake image proposals и comic/manhwa layout доступны из проекта. Для генерации администратор включает `screenplay.scene-fake-1`, `book.chapter-fake-1` и `image.variant-fake-1`; `ai.run`/`works.export` — отдельные grants. Реальных AI вызовов нет. EPUB 3.3 проверяется EPUBCheck 5.3.0 из `var/tools/epubcheck` с существующей Java. [Книжная совместимость](../compatibility/books.md) фиксирует Word/Chrome/RTL/notes и границы доступности.

Диапазон 101–110: [итог реализации и проверок](../../reviews/implementation/101-110.md). Локальная схема72. Комикс хранит отдельные языковые/lettering layers и exact panel sources, экспортирует PDF/PNG/web/editable ZIP. Раскраски и flat product layouts имеют immutable versions, safe SVG/PNG/PDF и protected artifacts; mockup выделен отдельно. Line-art и learner/key generation — local Fake (`coloring.lineart-fake-1`, `education.learner-fake-1`, `education.key-fake-1`), администратор включает routes/budget, `ai.run` остаётся отдельным grant. Teacher key DTO/artifacts/jobs дополнительно требуют `works.approve`, скачивание — `works.export`; learner DTO ключ не содержит. Общий worker:once обрабатывает новые jobs. Production output поддерживает sRGB, CMYK явно блокируется; [совместимость и ограничения студий](../compatibility/studios.md).

Диапазон 111–120: [итог реализации и проверок](../../reviews/implementation/111-120.md). Локальная схема78. Учебные материалы экспортируются раздельно для learner/teacher в DOCX/PDF/JSON через общий fenced pipeline. Раскадровка хранит exact shot refs, coverage/stale и image previews; экспортирует PDF/CSV/JSON/editable ZIP. Media импортирует собственные H264 MP4/PCM WAV, отделяет masters/proxies, хранит rational-frame timeline с TTL locks и собирает MP4/VTT/SRT/manifest. Дополнительный `vega-media:local` собирается через `infra/containers/media.Dockerfile` из уже имеющегося pinned FFmpeg runtime; [media compatibility](../compatibility/media.md), [профили animation/anime/K-pop](../compatibility/media-profiles.md). Narrative graph имеет typed AST без eval, same-graph FK, bounded state analysis и keyboard/table editor. Admin включает `narrative.branch-fake-1` и budget; `ai.run` остаётся отдельным grant. Local deterministic Fake предлагает ветку, человек принимает её в новую рабочую версию, прежний approved graph сохраняется. Реальный video adapter и игровой runtime не включены.

1. Команда пользователя «реализуй этап N» выбирает ровно карточку N из `plan.json`.
2. Прочитать требования/источники карточки, проверить фактическое состояние папки и подтверждённый результат зависимости. Ранее запущенный новый чат может менять документы; его текстовый отчёт не заменяет проверку файлов.
3. В `status.json` поставить `in_progress`. Реализовать только ограниченный результат карточки, соблюдая контракты/права/инварианты. Не создавать субагентов без явного запроса.
4. Выполнить относящиеся к задаче проверки. Если нужной среды/ответа/полномочий нет, отметить конкретный `blocked`, сохранить подготовку и запросить только недостающее. Не выдавать мок за реальную интеграцию.
5. Создать `reviews/implementation/N.md` с файлами, командами, фактическими результатами, ограничениями и демонстрацией. `NOT_RUN` не равен `PASS`.
6. Поставить `verified` только после технических проверок, `accepted` — только после соответствующего явного решения пользователя. После одиночного этапа остановиться. Если пользователь запросил диапазон, последовательно выполнить весь диапазон с проверкой зависимостей и отчётом каждого этапа.

Состояния: `planned`, `in_progress`, `blocked`, `implemented`, `verified`, `accepted`. `implemented` означает, что код есть, но необходимые проверки ещё не подтверждены. Зависимость удовлетворяется `verified` или `accepted`, а не обещанием прошлого чата.

Воспроизводимый выбор работы: `python -X utf8 tools/docs/next_work.py`. Read-only отчёт выводит available и корневые блокировки по фактическим plan/status после проверки их структуры. Пустой список не разрешает обходить зависимости. [Аудит продолжения от1fe3cbd](../../reviews/implementation/dependency-audit-2026-10-23.md).

Для сбора конкретики по157–176: [чек-лист сведений, решений и независимой локальной подготовки](../../infra/environments/README.md#что-необходимо-для-этапов157176). Подготовку можно выделять в ограниченные подэтапы с обоснованными зависимостями; она не завершает исходные карточки и не снимает внешние блокировки.

В `plan.json` ID после выдачи плана не перенумеровываются. При необходимом дроблении добавить строковые ID `N.1`, `N.2` и явные `depends_on`; исходный N остаётся незавершённым до всех частей. Обновить `status.json` новыми строками, сохранив прежние статусы и evidence. Изменение зависимости для независимой работы при внешней блокировке фиксируется с причиной в отчёте; оно не отменяет саму функцию.

Документ 21 строится командой `python tools/docs/build_implementation_plan.py`. Скрипт читает plan.json, обновляет Markdown и не изменяет существующий status.json. Он не выполняет никакой этап продукта.

Проверка существующего комплекта: `.\tools\dev\pnpm.ps1 docs:check`. Она проверяет ID и зависимости, статусы, существование evidence, обязательные разделы отчётов завершённых этапов, соответствие документа 21 plan.json и локальные Markdown-ссылки/якоря. Внешние адреса не запрашиваются. Будущие пути в code examples не обязаны существовать. Команда только читает файлы и возвращает ненулевой exit code при ошибке.

Проверки самого валидатора: `.\tools\dev\pnpm.ps1 docs:test` (стандартная библиотека Python, без дополнительных пакетов). Временные fixtures изолированы в игнорируемом `artifacts/stage-2/tests`; перед очисткой проверяется абсолютная область каталога. Валидатор подтверждает структуру доказательств, но не может подтвердить, что описанные продуктовые проверки действительно запускались, и не заменяет решение пользователя о приёмке.

Шаблон отчёта завершённого этапа:

```markdown
# Этап N — название
Дата: дата выполнения. Статус: verified
## Исходное состояние
Требования и фактически существовавшие файлы.
## Изменённые файлы
Список реальных изменений.
## Фактические проверки
Команда / среда / ожидаемое / фактическое / PASS|FAIL|NOT_RUN.
## Демонстрация
Результат и команда запуска.
## Ограничения
Оставшиеся ограничения или blocker.
Следующий этап: N+1.
```

Диапазон 121–131: [итог реализации и проверок](../../reviews/implementation/121-131.md). Схема86. Narrative package/CLI, языковые редакции19 (UI и уведомления — русский; pt-BR/zh-Hans), glossary/TM/stale, independent Fake translation jobs, bilingual editor, font/glyph/overflow proof и immutable text/layout approvals. Page/spread/frame/master editor, TTL locks/CAS, exact locked-spread approval, Chrome flow/TOC/footnotes/PDF. Versioned output profiles сохраняют неизвестные параметры и не объявляют файл печатно готовым; [production profiles](../compatibility/production-profiles.md). Native review и реальный printer profile ещё требуются; следующий этап132.

Диапазон 132–142: [итог реализации и проверок](../../reviews/implementation/132-142.md). Схема94. Универсальный этап132.1 и133–142 (включая136.1/136.2) verified;132/132.2 blocked до квалификации реальной типографии. Digital release, поиск/отчёты, подписанный зашифрованный перенос и локальный симулятор каналов: [границы и эксплуатация](../compatibility/releases-portability.md). Следующий этап143.

Диапазон143–153: [итог и проверки](../../reviews/implementation/143-153.md). Схема95;143–144 verified — центр дистрибуции/статистики и подписанные защищённые webhook deliveries.145–153 blocked с явно обозначенными заглушками по решению пользователя: [что предоставить и доделать](../../infra/environments/README.md). Provisioning/purge/production backup/restore и real AI не выполнялись. Продолжение — принять решения145 и последовательно закрыть146–153; предыдущий132.2 остаётся отдельным gate.

Продолжение145–156: [подготовка и ограничения](../../reviews/implementation/145-156.md). Добавлены исполняемый capacity calculator, readiness по этапам, proposed brief и локальный MP4 inspector/decoder regression. Все145–156 остаются blocked: нет принятых cloud/policy/provider/media решений и реальных обязательных операций. [Что предоставить и доделать](../../infra/environments/README.md).
