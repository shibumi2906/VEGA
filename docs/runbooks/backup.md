# Backup — этап149

**ЗАГЛУШКА.** [Что настроить и проверить](../../infra/backup/README.md). PITR, WAL shipping, immutable retention и контроль backup age не настроены. Успешный portability roundtrip140 — не infrastructure backup.

После выбора provider добавить проверенные команды backup/manifest/verify и alert runbook. Все команды должны целиться в отдельный staging scope и не содержать ключей. Результат фиксировать отдельно от restore150.
