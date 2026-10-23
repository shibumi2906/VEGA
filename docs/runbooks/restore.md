# Полное восстановление — этап150

**ЗАГЛУШКА, NOT_RUN.** [Протокол](../acceptance/protocols/restore.md). Не запускать восстановление поверх dev/production.

После149 создать чистый изолированный scope, restore DB на выбранный checkpoint и objects по manifest, восстановить ключи отдельной ролью. До открытия ingress replay внешнего реестра tombstones, не воскрешать удалённые проекты; проверить отсутствие/hold/cancel. Проверить ACL/cross-project отрицательные случаи, hashes/refs/release artifacts, не повторять unknown paid jobs; перестроить search по актуальным источникам. Зафиксировать start/end/checkpoint/last committed transaction/sample и рассчитать фактические RPO/RTO, сравнить с15мин/4ч. Устранить обнаруженный дефект и повторить релевантные проверки. Только затем допустить среду пользователям.
