# Канал выпуска v1

Порт `Channel` в application/distribution/channel.ts: capabilities, validate, publish, status, recall, statistics. Вход publish закрепляет project/operation/release artifact hash и metadata version; UI и служебные сообщения русские, metadata.locale принимает языки редакций, включая pt-BR/zh-Hans. JSON DTO содержит машинные коды состояния.

Единственный подключённый адаптер — `vega-channel-simulator-1`, `simulator:true`. Он сохраняет внешнее состояние в отдельной транзакции БД. Это локальный тест; реальных внешних запросов, статистики аудитории или публикаций нет. Показатель views=0 является синтетическим. Capabilities не обещают возможностей будущего реального канала.

Сценарии: success, timeout-after-commit, timeout-before-commit, unsupported. Operation UUID стабилен, request hash связывает releaseId/metadata/channel/scenario. Повтор с другим payload отклоняется. Таймаут даёт unknown и job reconciliation_required. Повтор publish по той же операции запрещён сервисом; сначала status по operation ID. При неизвестном исходе до commit статус not_found требует решения пользователя, автоматического повтора нет.

После сверки история содержит найденный external ID и прежние attempts. Recall меняет состояние только канала; Release revoke — отдельное append-only событие. Существующий опубликованный симулятором эффект и его ID не удаляются. Перед подготовкой/исполнением проверяются текущие ACL, права на ресурсы и отзыв release. Подготовка и recall требуют текущего project approver и recent MFA.

Проверки: tests/integration/distribution/simulator.ts через security harness, включая timeout после commit, стабильный external ID, отсутствие второго эффекта и отдельные recall/revoke.
