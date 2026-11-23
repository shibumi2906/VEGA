# Реальные AI-провайдеры — этапы151–154

Общий внешний контур text/MT/video остаётся заглушкой. Для графики предусмотрен адаптер Nano Banana 2.1 в существующей очереди визуальных предложений. Реальная квалификация и фактические расходы фиксируются отдельно. Локальный Fake сохраняет своё обозначение. [Реестр решений](../../infra/environments/README.md).

Нужно для каждого типа: выбранный provider/model/API version/region, разрешённые data classes, data retention/training policy, egress hosts, scope credentials, актуальные цены/units/currency/date и spending cap. Ключи передавать через secret manager, не README или чат. Нужно отдельно решить, какие собственные synthetic данные можно отправить минимальным тестом.

Точки замены общих заглушек находятся в `apps/worker/src/adapters/pending-providers.ts`. Для изображений этап 152 использует отдельный адаптер этапа 194 и доказательства этапа 195.

| Этап | Реализация после решения | Фактическая проверка |
| --- | --- | --- |
|151 text|Адаптер общего AI contract, request identity, timeout/cancel/unknown reconciliation, quote/price snapshot, actual usage|Policy deny до сети; один разрешённый собственный текст; usage и списание сверены|
|152 image|Approved refs/masks, async polling, identity, artifact validation/storage, cancel/unknown cost|Реальный image artifact/hash и usage; потерянный платный ответ не повторять вслепую|
|153 MT|Source revision, scope/context/glossary, locale limits включая pt-BR/zh-Hans, price snapshot|Собственный текст разных письменностей; machine/review DTO; фактическая стоимость; deny до сети|

Перед включением заменить заглушки реализацией, связать её с существующим route registry/budget/worker и policy enforcement, выполнить contract/deny/timeout/reconciliation тесты. Поставщик с неизвестным outcome не считается автоматически идемпотентным. Зависимости150→151→152→153→154 сохраняются.

## Nano Banana 2.1 — этап 194

- Маршрут `image.variant-gemini-1` вызывает модель `gemini-nano-banana-2.1` по Gemini Developer API. Рабочий процесс передаёт явное задание и один–три утверждённых PNG. Локальные документы проекта и визуальная библия используются для проверки, без передачи их полного текста. Опции выпуска — 1K и 2K, генерация по референсам или правка первого изображения по тексту.
- В локальном VEGA откройте «Администрирование → Gemini», выберите проект и сохраните ключ. Ключ хранится зашифрованным. Если у проекта ещё нет бюджета, VEGA устанавливает $1.25. При сохранении администратор получает право `ai.run` для выбранного проекта. Локальный сервер начинает обработку после отправки задания в визуальной студии.
- Резерв VEGA — 250 000 микродолларов США за попытку, без автоматических повторов. Оценка по возвращённым токенам использует ставки за вход, текст и рассуждение, и изображение. Оценка не заменяет сверку с фактическим счётом Google. [Тарифы Gemini](https://ai.google.dev/gemini-api/docs/pricing/#gemini-nano-banana-21), [контракт API](https://ai.google.dev/api/generate-content).
- Перед запросом сохраняется запись внешней отправки. При тайм-ауте или неполной информации о потреблении задание остаётся на сверке и резерв сохраняется. Повтор с тем же ключом возвращает то же задание. Успешный файл проверяется сканером и сохраняется как отдельная версия. Для правки сохраняется прежняя версия, автор видит обе, утверждение остаётся ручным. Права на выпуск результата назначаются отдельно.
- Поддержана текстовая правка изображения. Локальные растровые маски остаются в прежнем редакторе и не передаются этому маршруту. [Протокол платного прогона](../acceptance/protocols/providers.md#nano-banana-21--этап-195).

##154: video — явная заглушка

`PendingRealProviders.video()` безусловно отказывает VIDEO_PROVIDER_NOT_CONFIGURED; маршрут/секреты/сеть не включены. Нужны конкретные provider/model/API/region/data-retention, стоимость за seconds и upper cap, attempt limit, approved refs/masks и принятое media definition. После выбора реализовать async start/poll/cancel/status/reconcile через existing job identity/fencing/budget registry, без нового business schema и без blind retry неизвестного оплаченного исхода. Проверить, что поздний ответ cancelled/fenced задачи не применяется, usage учитывает фактические seconds/attempts. Минимальный разрешённый реальный clip/hash/usage ещё не получен. Generic local FFmpeg и технический fixture не являются video provider.

Продуктовая фиксация155 и реальный прогон156: [сценарий](../acceptance/scenarios/media.md), [протокол](../acceptance/protocols/media.md). Предложенный brief не является разрешением генерировать. Требования154 остаются blocked также по зависимости153.
