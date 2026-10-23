# Реальная PostgreSQL разработки

`database/migrations` — миграции приложения; `docs/database/schema.sql` и `prototype/database/001_initial_schema.sql` остаются историческими неполными прототипами и не запускаются автоматически.

Локальные сервисы VEGA используют отдельный Compose project `vega-dev`, свои network/volumes и порты: PostgreSQL `127.0.0.1:15432`, MinIO API `19000`, console `19001`, SMTP `11025`, Mailpit UI/API `18025`. Контейнеры других проектов не изменяются. Credentials генерируются локально в игнорируемый `var/dev/services.env`, не выводятся скриптом и не лежат в `.env.example`. Не заменяйте credentials существующего volume случайными новыми значениями.

```powershell
.\tools\dev\pnpm.ps1 dev:up
.\tools\dev\pnpm.ps1 dev:services:smoke
.\tools\dev\pnpm.ps1 dev:status
.\tools\dev\pnpm.ps1 dev:down
```

`dev:down` останавливает только VEGA и сохраняет все named volumes; в команде нет `--volumes` или глобального prune. После повторного `dev:up` проверка `node tools/dev/services-smoke.mjs --verify-persistence` читает сохранённые DB/object markers, не создавая их заново. Mail smoke доставляет письмо только локальному catcher; relay во внешнюю почту не настроен. Сеть bridge отдельная для VEGA, порты публикуются только на loopback. `internal: true` в установленном Docker Desktop не публиковал эти порты, поэтому здесь не применяется; отдельная изоляция egress будущих workers остаётся профильной задачей, а не свойством этого dev bridge. Реальные персональные/проектные данные пока не загружаются.

Базы: `vega_dev` для разработки; `vega_test` — disposable доменные/HTTPS тесты; `vega_migration_test` — отдельный миграционный harness с частичным журналом; `vega_portability_test` — отдельная disposable БД полного offline roundtrip. Не применять полный каталог миграций к migration harness после его unit fixtures. Init SQL создаёт test DB только при первом создании volume. Административный operator используется только локальными bootstrap-инструментами; API не использует его полномочия. Этап 9 добавил отдельные `vega_migrator`, `vega_app`, `vega_worker` и транзакционный адаптер.

## Миграции и транзакции

```powershell
.\tools\dev\pnpm.ps1 db:bootstrap
.\tools\dev\pnpm.ps1 db:migrate
.\tools\dev\pnpm.ps1 test:database
```

Bootstrap идемпотентно создаёт локальные роли из игнорируемого credential-файла; app/worker не SUPERUSER/CREATEDB/CREATEROLE/BYPASSRLS и не владельцы схемы. Migrator владеет схемой/миграциями, API эти credentials не получает. Инструменты сейчас разрешают только loopback:15432 и имена vega_dev/vega_test; production migration-конфигурация не выдумана заранее.

Миграции: `0001_name.sql`, монотонный уникальный числовой prefix, UTF-8. Запущенный файл не редактируется: новый SQL получает новый номер. Runner держит session advisory lock, сверяет SHA-256 всех применённых файлов, каждый новый SQL и запись `vega_migrations.applied` коммитит одной транзакцией. Повтор ничего не применяет, изменённый/отсутствующий checksum, out-of-order или второй runner дают ошибку. Сам SQL не должен содержать собственные COMMIT/BEGIN; миграции — доверенный код команды, не пользовательская загрузка. Автоматического destructive down нет: нужна новая forward migration либо проверенный restore plan.

`test:database` с этапа 16 работает только в vega_migration_test, перед сбросом проверяет current_database. Удаляются только test harness, migration ledger и baseline metadata этой тестовой БД. Проверяются чистая миграция/повтор, checksum, конкурирующий runner, rollback DDL/ledger, запрет DDL/ledger write app/worker и commit/rollback/очистка SET LOCAL в повторно используемом pooled client. vega_dev и другие проекты не сбрасываются. Временный migration fixture удаляется только после проверки его абсолютного расположения внутри artifacts/stage-9.

UnitOfWork использует один PoolClient от BEGIN до COMMIT/ROLLBACK, задаёт trusted UUID organization/actor через параметризованный `set_config(..., true)` и освобождает соединение. При сбое rollback соединение выбрасывается. Это транзакционный фундамент, не готовая реализация всех будущих RLS/ACL: FORCE RLS и граница pre-auth добавлены в 0009; см. policies/README.md.

Текущая `0001_platform.sql` — инфраструктурный baseline metadata, не старые 42 таблицы прототипа. В 0002–0005 реализованы аккаунты, private credentials, одноразовые токены, сессии, rate buckets и безопасные notification records. 0006–0015 добавляют MFA, service accounts, grants, company RLS, проекты/approver, аудит, project lifecycle и immutable work snapshots. Инварианты — docs/database/invariants.csv. Дальнейшие доменные таблицы добавляются по срезам. Основания: [node-postgres transactions](https://node-postgres.com/features/transactions), [PostgreSQL advisory locks](https://www.postgresql.org/docs/17/explicit-locking.html#ADVISORY-LOCKS).

Образы закреплены digest, автоматический pull запрещён. PostgreSQL 17 и MinIO переиспользованы с машины; отсутствовал только Mailpit, скачан конкретный release v1.31.5. Лицензии: PostgreSQL License; MinIO AGPL-3.0; Mailpit MIT. Это отдельно запускаемый локальный стенд без модификации MinIO/распространения образов и без выбора production-провайдера. Условия распространения/production/support оцениваются отдельно на соответствующем этапе.

Источники лицензий/образов: [PostgreSQL](https://www.postgresql.org/about/licence/), [MinIO source/license](https://github.com/minio/minio), [Mailpit](https://github.com/axllent/mailpit), [Mailpit Docker](https://mailpit.axllent.org/docs/install/docker/). Точные локальные digests находятся в `infra/compose/compose.dev.yaml`; при обновлении pin повторяются smoke и проверка сохранения данных.
