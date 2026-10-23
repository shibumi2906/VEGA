# Защищённые исходящие вебхуки — этап144

Поддержаны project-scoped subscriptions только для `distribution.published`, `distribution.recalled`, `distribution.unknown`. Настройка и просмотр очереди требуют действующего project approver; создание/ротация/отключение — recent MFA, доставке нужен current export ACL включая источники выпуска. Endpoint не получает текст, названия, artifact URLs, credentials или external ID. Payload: version/eventId/type/projectId/operationId. enqueue выполняется в транзакции истории дистрибуции; бизнес-событие стабильно по organization/operation/state, повтор reconcile/recall не создаёт повторную доставку одной subscription.

## Настройка

Оператор передаёт `VEGA_WEBHOOK_ALLOWED_HOSTS` как точный список DNS-имён через запятую и `VEGA_WEBHOOK_KEYS_JSON` как secret manager injection. Ключи имеют отдельный webhook namespace, не являются project/provider/MFA credentials и не записываются в БД или Git. Структура без настоящего секрета: `{"webhook.subscription-a":{"version":1,"secret":"<64 lowercase hex chars>"}}`. Каждый key_ref уникален для subscription; endpoint URL не содержит auth/query/fragment. По умолчанию allowlist и keyring пусты, отправка выключена. Указывайте реальные доверенные endpoints только после разрешения на передачу минимальных событий.

API под `/v1/projects/:projectId/distribution/webhooks/subscriptions`: GET — настройки/очередь; POST `{endpoint,eventType,keyRef}` — создать; POST `/:id` с `{keyRef,enabled}` — ротация либо отключение. Для ротации сначала добавить новый key_ref/version/secret в secret manager и перезапустить процессы с новым keyring, затем изменить subscription. Сохранить старый секрет у получателя на время возможной уже начатой доставки; будущие попытки используют текущий key_ref/version. API никогда не возвращает секреты.

Запуск в существующем worker: `tools/dev/pnpm.ps1 worker:once --organization <UUID> --user <approver UUID> --webhook-project <project UUID> --limit 10`. Параметр явно выбирает проект; очередь имеет свои leases и не маскируется под AI jobs. В production нужен согласованный scheduler/polling и alerts; облачный deploy остаётся blocked148. Этот диапазон проверяет реальный локальный receiver, не production-доставку.

## Протокол получателя

`x-vega-signature: sha256=<hex>` — HMAC-SHA256 от точных UTF-8 bytes `timestamp.eventId.body`, ключ — bytes из hex secret. Остальные headers: `x-vega-timestamp` (Unix seconds), `x-vega-event-id`, `x-vega-key-version`. Окно свежести±300с; проверка timing-safe. Повтор содержит тот же event ID и body, новый timestamp/signature. `verifyWebhook` проверяет подпись/время/переданный набор уже обработанных событий. Набор в памяти — только вспомогательный тестовый интерфейс, не долговременная защита получателя.

У production receiver необходим durable unique event ID и атомарная запись вместе с business effect. Сначала проверить свежесть/подпись, затем признать уже выполненное событие успешно доставленным (2xx) без повторного эффекта; не применять повтор как новую команду. Неизвестный исход HTTP после timeout приводит к повтору того же события. Получатель обязан обеспечить дедупликацию, exactly-once транспорт не обещается.

## Доставка и ограничения

Только HTTPS443, точный operator host allowlist, TLS hostname validation. IP literals/localhost/private/link-local/reserved/IPv4-mapped/transition IPv6, URL credentials/query/fragment и redirects запрещены. Все DNS answers проверяются заново на каждую попытку; socket использует один проверенный IP с исходными Host/SNI, без повторного lookup. DNS и HTTP ограничены5с, connection reuse выключен. Production egress firewall должен независимо ограничивать сеть.

Локальный HTTP допускается только программным `network.testReceiver`, точным URL с literal127.0.0.1 и явным портом. Environment-переключателя для test bypass нет; обычный API его не включает.

Очередь: пять попыток, интервалы30/60/120/240с,30с lease/token fence, затем DLQ. Restart после истечения lease повторяет тот же event ID. При отключённой subscription или отозванном source ACL доставка отменяется; уже начатый HTTP нельзя отозвать задним числом. Response body не сохраняется, только error class. DLQ видна через GET; автоматического blind redrive нет. Чтобы разобраться, оператор сначала проверяет receiver по event ID. Реальные внешние receivers, production scheduler/alerting и облачный egress ещё не проверены.

Основание сетевого транспорта: [Node HTTPS request](https://nodejs.org/api/https.html); рекомендации защиты [OWASP SSRF](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html).
