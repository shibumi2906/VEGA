# Реальные AI-провайдеры — этапы151–154

**ЗАГЛУШКИ: внешние text/image/MT/video адаптеры не подключены, реальные запросы и расходы отсутствуют.** Нынешний local Fake сохраняет своё обозначение и не подтверждает эти этапы. [Реестр решений](../../infra/environments/README.md).

Нужно для каждого типа: выбранный provider/model/API version/region, разрешённые data classes, data retention/training policy, egress hosts, scope credentials, актуальные цены/units/currency/date и spending cap. Ключи передавать через secret manager, не README или чат. Нужно отдельно решить, какие собственные synthetic данные можно отправить минимальным тестом.

Точки замены: `apps/worker/src/adapters/pending-providers.ts`. Все четыре метода сейчас безусловно завершаются отказом; настройка environment не включает их.

| Этап | Реализация после решения | Фактическая проверка |
| --- | --- | --- |
|151 text|Адаптер общего AI contract, request identity, timeout/cancel/unknown reconciliation, quote/price snapshot, actual usage|Policy deny до сети; один разрешённый собственный текст; usage и списание сверены|
|152 image|Approved refs/masks, async polling, identity, artifact validation/storage, cancel/unknown cost|Реальный image artifact/hash и usage; потерянный платный ответ не повторять вслепую|
|153 MT|Source revision, scope/context/glossary, locale limits включая pt-BR/zh-Hans, price snapshot|Собственный текст разных письменностей; machine/review DTO; фактическая стоимость; deny до сети|

Перед включением заменить заглушки реализацией, связать её с существующим route registry/budget/worker и policy enforcement, выполнить contract/deny/timeout/reconciliation тесты. Поставщик с неизвестным outcome не считается автоматически идемпотентным. Зависимости150→151→152→153→154 сохраняются.

##154: video — явная заглушка

`PendingRealProviders.video()` безусловно отказывает VIDEO_PROVIDER_NOT_CONFIGURED; маршрут/секреты/сеть не включены. Нужны конкретные provider/model/API/region/data-retention, стоимость за seconds и upper cap, attempt limit, approved refs/masks и принятое media definition. После выбора реализовать async start/poll/cancel/status/reconcile через existing job identity/fencing/budget registry, без нового business schema и без blind retry неизвестного оплаченного исхода. Проверить, что поздний ответ cancelled/fenced задачи не применяется, usage учитывает фактические seconds/attempts. Минимальный разрешённый реальный clip/hash/usage ещё не получен. Generic local FFmpeg и технический fixture не являются video provider.

Продуктовая фиксация155 и реальный прогон156: [сценарий](../acceptance/scenarios/media.md), [протокол](../acceptance/protocols/media.md). Предложенный brief не является разрешением генерировать. Требования154 остаются blocked также по зависимости153.
