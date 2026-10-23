# Выпуски, поиск и переносимость

## Цифровой выпуск
Проект → Проверка и выпуск. Выбрать exact layout/profile versions, рынок, выполнить preflight и поставить candidate build в очередь. `worker:once` с реальным actor обрабатывает `release.build` и `distribution.send`. Candidate bytes доступны только после fenced commit и повторных ACL/rights проверок; preview/download связаны одним SHA-256. Частичные bytes не выдаются. Утверждение требует текущего approver/recent MFA и exact locked-spread approvals; исправление входов требует новой проверки. Несколько business releases могут ссылаться на одинаковые bytes. Revoke сохраняет историю.

Пока поддержан digital layout PDF. Print/media выдаются как blockers с действиями исправления; существующие специализированные media exports остаются отдельными. PDF/X, CMYK, ICC и printer qualification — [132.2](../adr/ADR-T008-print.md), не автоматический результат заполнения профиля. Chromium version/font hashes сохраняются в proof. Это не типографская или лингвистическая приёмка.

## Поиск и отчёты
FTS/simple, нормализованный NFKC/trigram index, точные refs и source recheck. Outbox складывает pending rebuild, `worker:once` обновляет проекцию; manual rebuild доступен из проекта. Counts/snippets/suggestions и LSA training/ranking вычисляются только для разрешённых актуальных источников. Неактуальная запись скрывается до rebuild.

Локальная `vega-tfidf-lsa-1` — настоящая latent semantic analysis на разрешённом корпусе, не Fake/provider. Versioned model hash и embeddings сохраняются; максимум 500 документов по 20 000 символов, vocabulary 10 000, до 8 измерений. Проверен размеченный небольшой английский медицинский/животный корпус, включая результат без точного слова запроса. Это не оценка качества всех 19 языков и не cross-language neural model. CJK tokenization и большие коллекции требуют дальнейшей оценки. Изображения: переиспользован dHash-8x8, exact source hash/provenance, coarse threshold и human review; внешнего мониторинга/юридических заключений нет.

Фильтры type/language/state/author/time, pagination, точный источник, задачи на revision/node. Отчёты tasks/releases/costs/continuity/rights/impact/imports/audit используют текущие ACL, CSV содержит те же строки/поля и экранирует формулы. Некоторые существующие source services ограничивают свои списки (tasks 100, impact 50, releases 100); это не полная аналитическая выгрузка неограниченного объёма. Неизвестная source locale показана как und, не выдуманный перевод.

## Переносимый пакет
Контракт [v2](../contracts/schemas/portability/package.schema.json) отделён от исторической schema 1.1. Sections/counts/files/SHA-256/schema/exclusions обязательны; пустой или неизвестный manifest отклоняется. ZIP ограничен 16 MiB uncompressed, 500 entries, 10 000 rows/file и ratio 100. Карантин находится в памяти изолированного converter: пути, symlinks, case collisions, drive/UNC, Unicode aliases, CRC/hash/counts проверяются; extractall не используется. Dry-run не меняет primary data и не вызывает AI.

Экспорт выбирает явный whitelist domain tables, а не БД/файловую систему целиком. Canon, works/drafts/revisions/director/layout и studio docs, dependencies/profiles/localization/rights сохраняются. Master/допустимые proxy bytes включаются только при подтверждённом owned/portability праве; для остальных есть причина exclusion и метаданные. Credentials/provider configuration/grants/sessions, активные jobs/notification delivery и внешние публикации не экспортируются. Teacher keys дополнительно требуют works.approve.

Source tables читаются в одной repeatable-read транзакции; конкурентная вставка canon branch проверяется отдельным соединением. Перед выдачей encrypted bytes повторно проверяются текущие source grants и права на включённые assets.

Manifest подписан Ed25519 и связан с каждым payload file. ZIP шифруется настоящим age; runtime дополнительно проверяет hash age.exe. Новый экземпляр доверяет собственному ключу или открытому ключу, который оператор явно добавил в локальный trust registry. Публичный ключ из архива сам по себе не даёт доверия. Из закрытых ключей экземпляра/получателя ничего не входит в пакет.

Импорт выполняет stable UUID remap в новый проект; constraints/triggers/RLS не отключаются. Canonical bytes/hash пересчитываются после remap, текст сохраняется. Assets сканируются и staging blobs не доступны через API до metadata commit; rollback не оставляет доступный partial project. При ошибке после staging возможен недоступный orphan blob для последующей operator GC; удаления пользовательских объектов нет. Повтор operation ID возвращает тот же проект. Source approvals/decisions сохраняются как исторические данные в подписанном пакете, без автоматической активации; works/director возвращаются в working. Комментарии импортируются resolved, pending suggestions не применяются. Архивное происхождение автора остаётся в исходном подписанном пакете; operative foreign user FK сопоставляются импортирующему actor, новые аккаунты/чужие grants не создаются.

Нелицензируемые media masters/proxies остаются unavailable metadata: такой timeline потребует замены ресурса. Тесты подтверждают core book/layout/profile/asset graph и отдельную чистую vega_portability_test без AI settings; это не заявка на exhaustively verified roundtrip каждой комбинации всех студий. Открытая ранее интеграция rich/nested editor с working_document остаётся ограничением прежних этапов.

## Локальные ключи и команды
`node tools/operator/package-keys/create.mjs` создаёт новый signing key в игнорируемом var/dev без перезаписи. Публичный ключ можно получить через authenticated `/v1/portability/signing-key`. Для другого экземпляра: `node tools/operator/package-keys/trust.mjs PATH_TO_PUBLIC_PEM`; проверить fingerprint по независимому доверенному каналу и указать его в import UI. Импорт — только administrator/recent MFA.

Age закреплён в tools/operator/package-keys/age.lock.json; для отсутствующей локальной копии: `tools/operator/package-keys/install-age.ps1`, сверяющий archive/executable SHA-256. Источник и лицензия — [официальный age](https://github.com/FiloSottile/age/releases/tag/v1.3.2). Ключ получателя: `.tools/age/age/age-keygen.exe -o var/dev/project-identity.txt` (закрытый файл не коммитить). Расшифровка: `.tools/age/age/age.exe -d -i var/dev/project-identity.txt -o artifacts/project.zip artifacts/project.age`. В UI загружается подписанный расшифрованный ZIP, не закрытый ключ.

## Тестовый канал
Единственный адаптер — [локальный simulator](../contracts/adapters/channel/README.md). API/UI явно показывают simulator. Timeout после commit даёт unknown; сверка находит один external ID и не повторяет публикацию. Recall и Release revoke разделены. Реальный канал и реальные audience statistics не включены.
