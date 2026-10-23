# Реальные AI-провайдеры — этапы151–153

**ЗАГЛУШКИ: внешние text/image/MT адаптеры не подключены, реальные запросы и расходы отсутствуют.** Нынешний local Fake сохраняет своё обозначение и не подтверждает эти этапы. [Реестр решений](../../infra/environments/README.md).

Нужно для каждого типа: выбранный provider/model/API version/region, разрешённые data classes, data retention/training policy, egress hosts, scope credentials, актуальные цены/units/currency/date и spending cap. Ключи передавать через secret manager, не README или чат. Нужно отдельно решить, какие собственные synthetic данные можно отправить минимальным тестом.

Точки замены: `apps/worker/src/adapters/pending-providers.ts`. Все три метода сейчас безусловно завершаются отказом; настройка environment не включает их.

| Этап | Реализация после решения | Фактическая проверка |
| --- | --- | --- |
|151 text|Адаптер общего AI contract, request identity, timeout/cancel/unknown reconciliation, quote/price snapshot, actual usage|Policy deny до сети; один разрешённый собственный текст; usage и списание сверены|
|152 image|Approved refs/masks, async polling, identity, artifact validation/storage, cancel/unknown cost|Реальный image artifact/hash и usage; потерянный платный ответ не повторять вслепую|
|153 MT|Source revision, scope/context/glossary, locale limits включая pt-BR/zh-Hans, price snapshot|Собственный текст разных письменностей; machine/review DTO; фактическая стоимость; deny до сети|

Перед включением заменить заглушки реализацией, связать её с существующим route registry/budget/worker и policy enforcement, выполнить contract/deny/timeout/reconciliation тесты. Поставщик с неизвестным outcome не считается автоматически идемпотентным. Зависимости150→151→152→153 сохраняются.
