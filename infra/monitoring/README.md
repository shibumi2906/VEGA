# Локальные аудит и телеметрия

Аудит хранится в PostgreSQL, append-only для app-role; запись событий login, grants и проектов происходит DB trigger в той же транзакции. Обработка login failure не сохраняет введённую почту или пароль. Service principal сохраняется отдельно от user.

GET /v1/operations/audit: targetId, after, before; максимум 200 событий. Чтение требует активного admin, recent MFA и отдельного company audit.read grant. GET /v1/operations/metrics имеет тот же контроль. В ответе — ограниченные счётчики и последние 200 spans с длительностью, без URL, заголовков, email, текста, ошибок и входных payload. Это локальная ограниченная телеметрия; внешний collector/exporter и retention/backups БД выбираются при облачном развёртывании.

Telemetry принимает только конечные имена операций и outcome/duration. Любая неизвестная строка становится other. HTTP logger отключён. Не добавлять произвольные поля/exception message без отдельного теста с canary secret. API errors скрывают SQL DETAIL и внутренние исключения.
