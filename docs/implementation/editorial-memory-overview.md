# Editorial memory / Редакторская память

Подробное описание механизма и его границ. Обзор продукта: [English](../../README.md) · [Русский](../../README.ru.md).

### English

**Memory-augmented generation with human-in-the-loop feedback.** VEGA lets a team reuse its editorial experience across requests. In the Creative Studio, an accepted text revision can produce a proposed lesson with the editor’s feedback, a before/after example and a reference to the saved source. An editor reviews, adjusts or rejects that lesson before it becomes active. Later requests retrieve applicable confirmed rules and include them in the model’s context. Model weights remain unchanged; the application adapts through persistent memory and context engineering.

For example, an editor can confirm “express emotion through observable actions” for screenplays. That preference can then guide later screenplay requests. A series also has structured continuity memory: approved events, character state and knowledge, and unresolved story threads, scoped to its branch and story time. This gives authors a way to carry decisions from one episode to the next and control which lessons become reusable.

The implementation demonstrates several engineering concerns beyond prompt composition:

- **Traceable context:** PostgreSQL stores versioned lessons and source references; each generation request records its selected context and rule versions.
- **Controlled retrieval:** project, format and series scopes, lexical relevance and context-size budgets govern selection. Company-wide publication and cross-project adoption are explicit operations with access checks.
- **Reliable revision workflows:** compare/accept/reject, immutable source revisions, stale-context checks, tenant isolation through PostgreSQL RLS, atomic token reservations and request deduplication protect the editing cycle.

Confirmed editorial rules also guide supported text-field edits in native studio documents. Automatic lesson proposals currently originate in the Creative Studio text-revision workflow. Technical checks cover persistence, access boundaries, continuity rules and revision behavior; the [paired model/editor evaluation](../../docs/runbooks/memory-evaluation.md) is prepared, while measurable gains in artistic quality and editing time remain to be established. See the [implementation checks](../../reviews/implementation/native-refinement.checks.json) and [memory implementation](../../packages/application/src/ai/creative/memory.ts).

### Русский

**Генерация с долговременной памятью и подтверждаемой человеком обратной связью** — *memory-augmented generation with human-in-the-loop feedback*. VEGA позволяет команде использовать накопленный редакторский опыт в следующих запросах. Принятая текстовая правка в творческой мастерской может создать предложение урока: замечание редактора, пример до/после и ссылку на сохранённый источник. Редактор проверяет, уточняет или отклоняет урок; только подтверждённое правило становится активным и подбирается в контекст последующих генераций. Веса модели остаются прежними: адаптация происходит через постоянную память и управление контекстом.

Например, правило «передавать эмоции через наблюдаемые действия» можно подтвердить для сценариев и использовать при дальнейшем написании. Для сериала отдельно сохраняются утверждённые события, состояния и знания персонажей, незавершённые сюжетные линии — с учётом ветки и времени событий. Автор может последовательно развивать историю и управлять тем, какие редакторские решения превращаются в повторно используемый опыт.

В реализации проработаны:

- **Прослеживаемость:** версии уроков и ссылки на источники хранятся в PostgreSQL; рядом с каждым запросом фиксируются выбранный контекст и версии правил.
- **Управляемый подбор:** учитываются проект, формат, сериал, лексическая релевантность и бюджет контекста. Публикация правила для компании и перенос в другой проект выполняются явно, с проверкой прав.
- **Надёжный цикл правок:** сравнение, принятие и отклонение, неизменяемые исходные версии, проверка устаревшего контекста, изоляция компаний через RLS, атомарное резервирование токенов и защита от повторного платного вызова.

Подтверждённые правила используются и при поддержанных текстовых правках в документах специализированных студий. Автоматические предложения уроков сейчас создаются в цикле текстовых доработок творческой мастерской. Технические проверки подтверждают сохранение памяти, права, правила непрерывности истории и работу версий. [Сравнительный прогон модели и редактора](../../docs/runbooks/memory-evaluation.md) подготовлен; влияние на художественное качество и время ручной правки ещё предстоит измерить. [Протокол проверок](../../reviews/implementation/native-refinement.checks.json), [код памяти](../../packages/application/src/ai/creative/memory.ts).

### Installation notes / Что важно при установке

**EN:** Follow the [development setup](../../docs/runbooks/development.md), including the first database bootstrap. For an existing local installation, start Docker and the configured services, apply migrations, then start VEGA with the commands below. Editorial memory requires migrations **0098–0100** and persists in PostgreSQL across application restarts. Configure the text-model API key in **Администрирование → OpenAI** (Administration → OpenAI); keep the database and server encryption keys durable, as described in the [credential runbook](../../docs/runbooks/openai-credentials.md). No model-training step is required. Retrieved memory consumes input tokens within the normal generation quota. Authors can disable editorial experience for an individual request, and edit or disable stored rules in the memory panel.

**RU:** Сначала пройти [подготовку окружения](../../docs/runbooks/development.md), включая создание базы при первой установке. Для существующей локальной установки запустить Docker и настроенные сервисы, применить миграции и запустить VEGA командами ниже. Для редакторской памяти нужны миграции **0098–0100**; записи хранятся в PostgreSQL и сохраняются после перезапуска приложения. Ключ текстовой модели настраивается в **Администрирование → OpenAI**; базу и серверные ключи шифрования необходимо сохранять согласно [инструкции](../../docs/runbooks/openai-credentials.md). Отдельное обучение модели не требуется. Память расходует входные токены в общей квоте генерации. Учёт редакторского опыта можно выключить для конкретного запроса, а сохранённые правила — изменить или отключить в панели памяти.

```powershell
.\tools\dev\pnpm.ps1 dev:up
.\tools\dev\pnpm.ps1 db:migrate
.\tools\dev\pnpm.ps1 dev
```

[Author workflow / Работа автора](../../docs/runbooks/creative-evolution.md) · [Native document revisions / Доработка документов студий](../../docs/runbooks/native-refinement.md)

Terminology: [context engineering and persistent memory](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents).

