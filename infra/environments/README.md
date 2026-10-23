# Этапы 145–156: незавершённые решения

**ЗАГЛУШКИ, не production-конфигурация.** Статусы145–156 — blocked. Здесь нет облачных ресурсов, оплаченных вызовов, включённого удаления или настроенного резервирования.

Источник отсутствующих решений: `pending-decisions.json`; null означает «решение не принято», а не ноль и не значение по умолчанию. Поля не содержат и не должны содержать пароли, токены или ключи. Секреты позже поступают только через выбранный secret manager.

Нужно предоставить:

- Поставщика облака, регион, требования резидентности и локальной зашифрованной копии.
- Валюту, месячный предел и отдельный предел расходов на тестирование; объёмы DB/objects, рост и egress.
- Сроки хранения рабочих данных, immutable backup и выпусков; окно отмены удаления, владельца legal hold и порядок снятия hold.
- Ответственного за escrow ключей и операторов восстановления. Требования OPS-002 уже заданы: RPO ≤15 минут, RTO ≤4 часов; отступления требуют отдельного решения.
- Конкретных text/image/MT/video поставщиков и моделей, регионы, режим хранения данных, разрешённые категории отправляемых данных, предел расходов теста.

Точки продолжения:

| Этап | Заглушка / инструкция | Что завершить |
| --- | --- | --- |
|145|[retention](../../docs/runbooks/retention.md), [capacity](../../docs/compatibility/capacity.md)|Выбрать варианты, подставить тарифы/объёмы, согласовать стоимость и политику|
|146|[deletion](../../packages/application/src/operations/deletion/README.md)|Реальное удаление всех слоёв и tombstone replay; AC-049|
|147|[cloud](../cloud/README.md)|Provider-specific IaC plan, digests, SBOM и scan; без auto-apply|
|148|[staging](../../docs/runbooks/staging.md)|Согласованный apply, synthetic dataset, закрытые endpoints, rollback|
|149|[backup](../backup/README.md)|PITR/WAL, immutable DB+objects, escrow, отдельные полномочия|
|150|[restore](../../docs/runbooks/restore.md)|Фактический isolated restore с tombstones и замером RPO/RTO|
|151–153|[providers](../../docs/compatibility/providers.md)|Конкретные адаптеры и минимальные разрешённые платные проверки|
|154|[video provider](../../docs/compatibility/providers.md)|Provider/model/region, async polling/cancel/reconcile, seconds/attempts/cap, права refs и реальный clip/cost|
|155|[brief](../../docs/acceptance/scenarios/media.md)|Принять или изменить предложенные шоты/длительность/звук/стиль/стоимость; записать основание решения|
|156|[media protocol](../../docs/acceptance/protocols/media.md)|Реально сгенерировать/смонтировать принятый образец, проверить шоты/стыки/звук, hash/cost и пользовательскую оценку|

`node tools/operator/check-production-readiness.mjs` печатает только имена недостающих полей и завершается ненулевым кодом. Даже после заполнения решений проверка останется NOT_READY, пока status=placeholder и пока evidence эксплуатации отсутствует. Изменение JSON само по себе ничего не развёртывает и не включает.

## Локальные инструменты подготовки

`tools/dev/pnpm.ps1 capacity:calculate` читает `capacity-input.json`. Без тарифов возвращает INPUT_REQUIRED/exit2 и totals=null. Заполнить каждый компонент: source HTTPS URL без секретов, asOf (дата тарифа), currency, unit, unitPriceMicros, monthlyUnits/testUnits. Один micro=0.000001 единицы валюты. Количества и ставки целые; выбрать достаточную гранулярность единиц (минута, MiB, тысяча tokens), не округлять скрыто. Тарифный снимок компонента должен включать все выбранные ресурсы; calculator не подбирает размеры, HA или цены самостоятельно. Отдельно учесть налоги/резерв. Суммы разных валют отклоняются. Большие итоги записываются строками без потери точности. Бюджеты monthlyBudgetMicros/testBudgetMicros проверяются раздельно. Повторить с отдельными input-файлами low/base/peak; передать путь после команды. URL в tests — синтетический example.invalid, не тариф поставщика.

Readiness теперь перечисляет missing inputs по каждому145–156, замечает удалённые обязательные поля и изменение исходных capacity/RPO/RTO целей. Готовность операций всё равно false: наличие значений и арифметический расчёт не заменяют IaC, реальную копию/restore или provider evidence.

Для154 нужны также videoProvider/model/region, videoDurationLimitSeconds, videoAttemptLimit, videoTestSpendingCap и mediaBriefDecision. Они остаются null. [Проект brief и технический MP4](../../tests/fixtures/studios/media/README.md) имеют разные назначения: первый — предложение для решения, второй — собственный regression fixture декодера из116. Ни один не подтверждает реальную video integration.
