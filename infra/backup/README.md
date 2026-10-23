# Этап149 — резервирование пока не настроено

**ЗАГЛУШКА.** Фактической резервной копии DB+objects и проверенного key restore в этом диапазоне нет.

Нужны облако/регион, scope, RPO≤15мин, срок immutable хранения, escrow owner и restore operators из [реестра](../environments/README.md). После148 настроить PITR/WAL и consistent object manifest (ключи/versions/hash/checkpoint), encrypted immutable destination в отдельной области/account; app credentials не должны иметь Delete/retention override. Хранить tombstones независимо и реплицировать их в recovery область. Писать success/failure/backup-age alerts без секретов.

Проверка: сделать реальную копию synthetic staging DB+objects; попытка удаления app credentials должна получить deny; восстановить escrow key из отдельной роли; записать safe evidence. Следующий отдельный этап150 проверяет весь restore, конфигурация backup не заменяет его.
