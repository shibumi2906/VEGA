# VEGA API события и интеграции

## Общие правила API

- Префикс API: `/v1`.
- Формат: JSON UTF-8.
- Идентификаторы: UUID.
- Компания и субъект определяются из проверенной серверной cookie-сессии либо scoped service token, а не из доверенного поля JSON. Браузер защищён CSRF/Origin; service principal не входит в UI.
- Изменяемые ресурсы используют `ETag` и `If-Match`.
- Длительные и платные операции требуют `Idempotency-Key`.
- Списки используют непрозрачный курсор и серверный предел размера страницы.
- Каждый JSON-ответ содержит `correlation_id`, каждый ответ — `X-Correlation-Id`; для byte stream достаточно заголовка. GET изменяемого ресурса отдаёт ETag; нет If-Match — 428, stale — 412, доменный конфликт — 409. Default/max limit: 50/200; cursor связан с scope/filters.

Ошибка имеет форму:

```json
{
  "code": "INPUT_STALE",
  "message": "Исходная редакция изменилась. Откройте сравнение перед применением.",
  "correlation_id": "uuid",
  "target_ref": {"type": "work_revision", "id": "uuid"},
  "retryable": false,
  "actions": [{"code": "OPEN_DIFF", "label": "Открыть сравнение"}]
}
```

Обязательные коды: `VALIDATION_FAILED`, `PERMISSION_DENIED`, `NOT_FOUND`, `PRECONDITION_FAILED`, `IDEMPOTENCY_CONFLICT`, `POLICY_DENIED`, `BUDGET_EXCEEDED`, `RIGHTS_BLOCKED`, `INPUT_STALE`, `PREFLIGHT_FAILED`, `JOB_FAILED`, `RATE_LIMITED`, `DEPENDENCY_UNAVAILABLE`.

## Основные ресурсы

### Организации и проекты

- `POST /v1/projects` — создать проект и назначить утверждающего.
- `GET /v1/projects/{id}` — получить обзор.
- `PATCH /v1/projects/{id}` — изменить настройки с `If-Match`.
- `PUT /v1/projects/{id}/approver` — заменить единственного утверждающего с аудитом.
- `GET /v1/projects/{id}/dashboard` — произведения, проблемы, задания и выпуски.

### Исходный замысел

- `POST /v1/projects/{id}/seeds` — создать ввод из синопсиса и параметров.
- `POST /v1/seeds/{id}/inputs` — добавить текст, файл или изображение.
- `GET /v1/seeds/{id}/assumptions` — получить допущения.
- `POST /v1/seeds/{id}/assumptions/{aid}/decide` — принять, изменить или отклонить.
- `POST /v1/seeds/{id}/generate` — запустить пакетное создание полного сценария и адаптаций.

### Импорт

- `POST /v1/uploads` — получить одноразовое право загрузки.
- `POST /v1/imports` — запустить обработку файла.
- `GET /v1/imports/{id}/review` — получить исходник, структуру и спорные места.
- `POST /v1/imports/{id}/commit` — подтвердить исправленную структуру.

### Канон

- `POST /v1/canon/branches` — создать ветку.
- `POST /v1/canon/entities` — создать сущность.
- `POST /v1/canon/facts` — предложить факт.
- `GET /v1/canon/conflicts` — получить конфликты.
- `POST /v1/canon/conflicts/{id}/resolve` — сохранить решение.
- `POST /v1/canon/snapshots` — утвердить снимок.

### Произведения и редакции

- `POST /v1/works` — создать произведение.
- `GET /v1/works/{id}/tree?revision_id=` — получить структуру редакции.
- `PATCH /v1/works/{id}/nodes/{node_id}` — изменить только рабочий узел с working_document_id/epoch и If-Match; immutable revision не является целью изменения. Финальный endpoint структурной команды формализуется из каталога до реализации API.
- `POST /v1/works/{id}/revisions` — зафиксировать новую редакцию.
- `GET /v1/revisions/{id}/diff?against=` — получить сравнение.
- `POST /v1/revisions/{id}/restore` — создать новую редакцию из старой.
- `POST /v1/revisions/{id}/approve` — утвердить точную редакцию.

### Режиссёрский сценарий

- `GET /v1/revisions/{id}/shooting-script` — получить сцены и кадры.
- `POST /v1/scenes/{id}/shots` — добавить кадр.
- `PATCH /v1/shots/{id}` — изменить камеру, действие, время, звук и комментарий.
- `POST /v1/revisions/{id}/timing/recalculate` — пересчитать хронометраж.
- `POST /v1/revisions/{id}/shooting-script/export` — создать производственный документ.

### Адаптации и игровой сценарий

- `POST /v1/adaptation-batches` — запросить несколько форматов.
- `GET /v1/adaptations/{id}` — получить состояние и результат.
- `GET /v1/changes/{id}/impact` — получить отчёт влияния.
- `POST /v1/impact-plans` — зафиксировать выборочные решения.
- `GET /v1/narrative-graphs/{id}` — получить ветвящийся граф.
- `POST /v1/narrative-graphs/{id}/validate` — проверить граф.
- `POST /v1/narrative-graphs/{id}/export` — создать JSON-пакет для движка.

### AI и задания

- `POST /v1/generation-batches` — запустить пакет с общей оценкой стоимости.
- `POST /v1/generation-jobs` — запустить отдельную способность.
- `GET /v1/jobs/{id}` — получить этап, прогресс, стоимость и результат.
- `POST /v1/jobs/{id}/cancel` — остановить будущие шаги.
- `POST /v1/proposals/{id}/accept` — принять результат в новый черновик.
- `POST /v1/proposals/{id}/reject` — отклонить результат.

### Локализация

- `POST /v1/language-editions` — создать языковые редакции.
- `POST /v1/language-editions/{id}/translate` — запустить перевод.
- `GET /v1/language-editions/{id}/issues` — ошибки языка и макета.
- `POST /v1/language-editions/{id}/approve` — утвердить редакцию.

### Выпуск и дистрибуция

- `POST /v1/release-candidates` — зафиксировать входы и запустить предпроверку.
- `GET /v1/release-candidates/{id}/preflight` — получить ошибки.
- `POST /v1/release-candidates/{id}/build` — собрать файл.
- `GET /v1/release-candidates/{id}/preview` — открыть просмотр конечных байтов.
- `POST /v1/releases` — утвердить выпуск.
- `POST /v1/releases/{id}/revoke` — отозвать выпуск.
- `POST /v1/distribution-packages` — собрать пакет внешнего канала.
- `POST /v1/distributions` — отправить через утверждённый адаптер.

## Фоновое задание

Задание хранит организацию, инициатора, вид операции, область, хеш входов, состояние, этап, прогресс, контрольную точку, попытки, стоимость, ошибку и ссылки на результаты.

Технические состояния задания: `queued`, `policy_check`, `running`, `waiting_external`, `validating`, `waiting_user`, `completed`, `failed`, `cancelled`. Они не заменяют простой жизненный цикл произведения.

## Внутренние события

Каждое событие содержит `event_id`, `schema_version`, `organization_id`, `aggregate_type`, `aggregate_id`, `aggregate_version`, `actor_id`, `correlation_id` и `occurred_at`.

Основной каталог:

- `ProjectCreated`
- `ProjectApproverChanged`
- `StorySeedSubmitted`
- `AssumptionDecided`
- `CanonSnapshotPublished`
- `WorkRevisionCreated`
- `WorkRevisionApproved`
- `DependencyBecameStale`
- `GenerationBatchRequested`
- `GenerationCompleted`
- `LanguageEditionBecameStale`
- `AssetRightsChanged`
- `ReleasePublished`
- `ReleaseRevoked`
- `DistributionRequested`
- `DistributionCompleted`
- `DistributionFailed`

События доставляются как минимум один раз. Получатели дедуплицируют `event_id` и не предполагают общий порядок между разными агрегатами.

## Вебхуки

Подписка ограничивается организацией, проектом и типами событий. Payload содержит минимальную ссылку, а полный объект запрашивается по API с текущими правами. Запрос подписывается HMAC с timestamp и event_id. Повторная доставка использует тот же event_id.

## Платформа Эдуарда

До получения фактического API фиксируется интерфейс адаптера, а не конкретные маршруты внешней платформы. Для подключения нужны:

- поддерживаемые типы файлов и пределы размеров;
- схема метаданных;
- авторизация;
- создание, обновление, отзыв и планирование публикации;
- ленты, блоки прокрутки, реклама и монетизация;
- статистика просмотров и доходов;
- обработка ошибок и идемпотентность;
- правила прав, возрастных ограничений и удаления.

После получения сведений создаётся отдельная версия контракта адаптера без изменения внутренней модели VEGA.

Исторические частичные прототипы — `contracts/openapi.yaml` и `contracts/event.schema.json`. Они ещё не синхронизированы со всеми правилами и не доказывают поддержку endpoint сервером. [Каталог команд](contracts/operation-catalog.csv) содержит исходные и недостающие намерения; legacy aliases не означают второй обязательный API. Полные DTO/operationId/errors/contract tests добавляются перед реализацией соответствующего endpoint.

## Согласованный контрольный срез фундамента

| Команда | Вход / полномочие | Состояние и атомарная запись | Ошибки | Будущий integration test |
|---|---|---|---|---|
| CreateProject | title/locale/approver_membership_id/rights_holder_id; project.create | active project + membership + non-null approver pointer + audit/outbox | 401/404 чужой объект, 422 неверный approver, 409 key conflict | Повтор создаёт один проект; cross-company и отсутствие назначения отвергнуты |
| EditWorkingNode | document_id/epoch/node_id/typed patch/If-Match; scoped work.edit | Рабочий AST/sequence; stable UUID сохраняется, revision не меняется | 428 нет версии, 412 stale, 409 epoch/immutable target, 422 cycle/cross-work | Конкурентный move виден как конфликт; approved hash не меняется |
| Snapshot | document/epoch/expected sequence/canon snapshot ref; work.snapshot | Barrier S → immutable revision/node versions/parent FK/hash/outbox; proposed canon допустим | 412 stale sequence, 409 epoch, 422 invalid tree/scope | Snapshot точно до S, поздние edits остаются рабочими; повтор не дублирует revision |
| ApproveRevision/Bundle | exact revision/manifest hashes/assumption decisions; только current project approver | Canon/revision decisions согласованно одной транзакцией без изменения содержания | 403 другой субъект, 409 unresolved assumptions/failed checks, 412 stale manifest | Смена/блокировка approver не допускает устаревшее принятие; один человек утверждает точные версии |

Это требования к будущим тестам, не отчёт об исполнении. Хранение/ключи/матрица доступа и job/outbox envelope заданы в разделах 6–11 документа 19. Перед внешним вызовом и применением результата повторно проверяются текущие grants, назначение, policy/budget и manifest. Полный набор payload schemas и SQL ограничений добавляется профильными этапами; старый prototype не считается их реализацией.
