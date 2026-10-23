# Этап146 — полное удаление не реализовано

**ЗАГЛУШКА, destructive path выключен.** `service.ts` отказывает независимо от environment. Существующий lifecycle проекта скрывает/отменяет удаление, но не закрывает AC-049.

Нужна принятая [retention policy](../../../../../docs/runbooks/retention.md), cancellation window и legal hold owner. Реализовать durable request/tombstone вне project purge, атомарные cancel/hold/lease и stop jobs; список DB/objects/search/cache/temp/реплик. Удалять реальные bytes только после окна и проверки hold; минимальный audit отдельно, backup expiry по политике. Replay tombstones обязан предшествовать restore ingress. Добавить миграции/сервис/API/UI/worker, проверить crash/resume/idempotency и отрицательные cancel/hold на synthetic проекте. До этих проверок заглушку не включать.
