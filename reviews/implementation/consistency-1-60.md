# Аудит согласованности этапов 1–60
Дата: 2026-10-18. Основание: local commit 421e079, чистая рабочая папка перед аудитом. Субагенты и push не использовались.

## Результат
Исходное состояние **не было полностью согласовано**, несмотря на quality 19/19 и отдельные тесты 55/55. Найдены и исправлены стыки между уже реализованными этапами. Старые отчёты остаются историческими доказательствами своих запусков; этот аудит уточняет актуальное состояние. Новые этапы 61+ не выполнялись.

Оставшаяся существенная граница: ProseMirror schema/editor этапа 50 и общий text-only working_document этапов 51–60 не имеют полного двустороннего адаптера всех rich blocks/marks/dual dialogue. Это явно обозначенные отдельные режимы, но **полная интеграция единого сценарного редактора ещё не подтверждена**. Порядок чтения nested AST этапа 33 исправлен; scene-команды flat-профиля его отклоняют вместо молчаливой перестановки дерева. Добавлено общее read-only соответствие legacy kind → screenplay block type: вложенные сцены без data.type правильно считаются в отчёте. Полного адаптера rich schema это не заменяет. Исторические verified означают технические проверки указанных профилей и не заменяют полной проверки всех требований продукта или accepted.

## Проверенные стыки и исправления
| Стык | Найдено | Исправление / регрессия |
|---|---|---|
| 39 → 53 → worker | Revision event попадает в общий outbox, но envelope и consumer знают только license; worker прекращает dispatch с EVENT_INVALID | Discriminated envelope/payload schema, отдельная immutable revision projection и общий transactional inbox; настоящий handleOutbox обрабатывает revision, повтор не дублирует эффект, подмена payload/metadata отвергается |
| 28/39 → 53 | Snapshot создавал business+outbox без append-only audit | 0042: SECURITY DEFINER trigger проверяет trusted actor/company, checkpoint/sequence/hash и записывает audit в той же транзакции. Прямой INSERT для app-role по-прежнему запрещён. Старые missing audit backfill только append |
| 31 → 53 | Повтор barrier на S мог вернуть старую revision после стороннего изменения HEAD, как будто она снова сохранена | Идемпотентный повтор допустим при том же HEAD; иначе BARRIER_HEAD_MOVED, без изменения HEAD |
| 24 → 55 | Contractor с work-scoped write не мог создать/завершить task: требовался project-wide write | Сначала projects.read, затем works.write на точный target, проверка активного проекта; тест разрешённого work и отказ чужому work |
| 26/32 → 60 | Read-only approver не мог открыть историю/approval UI: требовался writable working document | Отдельный вход «История и чтение», чтение точной immutable revision, отключённый snapshot без room; Chrome проходит exact approval без works.write |
| 33 → 56/57/58/59 | Общая сортировка position перемешивала scene и shot, поскольку позиции относительны родителю | Parent-first обход, сортировка только siblings, единый fallback block type для legacy kind, поддержка partial read projections; flat scene commands отвергают nested profile до mutation |
| 30 → 60 | History по случайному UUID не была хронологией | ORDER BY created_at/id; UUID cursor разрешается в точном work/branch с сохранением DB timestamp precision; 52 revision, две страницы без пропусков/дублей, чужой cursor отвергнут |
| 2 → README | Root README называл выполненными только 1–30 и предлагал снова начать 31 | Актуализированы 1–60, следующий 61, ссылки на этот аудит и явные ограничения общей schema |

## Охват 1–60
| Диапазон | Что проверено | Связанные реальные файлы / проверки |
|---|---|---|
| 1–10 | Pinned workspace, plan/status/dependencies, corpus, Docker/DB/migrations/UoW | package.json, toolchain.lock.json, tools/docs, tools/database, packages/persistence/src/unit-of-work.ts; docs/trace/toolchain/fixtures/database |
| 11–17 | Прототипы UI/collaboration/rendering/tree и граница между экспериментом и production | prototype/, tests/fixtures/, tests/performance/tree; prototype collaboration и 100000 node PostgreSQL regression; исторический rendering profile не выдан за production export |
| 18–29 | Identity/MFA/session/revoke, ACL hierarchy, RLS company context, approver, project lifecycle/audit | identity/access/projects/operations services и настоящие HTTPS/Chrome/SMTP/PostgreSQL security сценарии; ограничение app/identity/migrator ролей |
| 30–40 | Immutable versions/parents/hash, HEAD CAS, state machine, working AST, assets/rights, outbox/idempotency | migrations 0014–0023, application works/assets/operations, MinIO/Docker scanner; regression всех прежних security сценариев |
| 41–49 | Durable jobs/fencing/recovery, seed/canon/source/time/checks/snapshots и UI | migrations 0024–0032, operations/jobs/canon, safe worker, actual corpus и Chrome |
| 50–60 | Ограниченный editor profile, text ACK/offline/epoch/barrier, comments/tasks, structure/pages/production/reports/history | migrations 0033–0040, collaboration/editor/rendering; профильные тесты и новый cross-stage regression. Общий rich editor остаётся открытым пунктом выше |

## Размещение файлов
Документ 20 прямо является целевой структурой, а не инвентаризацией. В plan.files для 19/20/21/22/23/24/25/26/27/29 часть целевых каталогов не создана: реализация размещена совместно. Проверены реальные замены: sessions/account-recovery/tenancy — tests/security/identity.test.ts и integration/database; crypto — application/src/identity/mfa-crypto.ts и persistence/src/identity/password.ts; admin/access UI — app/router.tsx и features/projects/ProjectsScreen.tsx; context — persistence/src/unit-of-work.ts; project/access persistence — application services с UoW. Пустые папки для формального совпадения не создавались. ID/зависимости плана не менялись.

## Фактические проверки
- Сборка, lint и typecheck после исправлений: PASS.
- `tsx --test --test-name-pattern="cross-stage|53:" tests/security/identity.test.ts`: PASS 2/2 с настоящими PostgreSQL app-role, worker и Chrome. Никакие реальные аккаунты не создавались; только vega_test fixtures.
- Read-only catalog audit dev-БД: PASS, 72 доступные app-role company-таблицы имеют RLS+FORCE; app/worker не superuser/BYPASSRLS, app не имеет прямого INSERT в audit_events.
- Dev migration: applied=2/previouslyApplied=40, повтор applied=0/previouslyApplied=42; данные и volumes сохранены.
- Первый полный audit regression обнаружил несовместимость нового обхода с partial projection page view этапа 57. Корневой/скрытый ancestor может отсутствовать в read projection; это исправлено, canonical tree по-прежнему проверяет validateSnapshot при записи. Старый тест не ослаблялся.
- Окончательный `pnpm quality`: **PASS 19/19**; security/E2E **56/56 PASS**, включая все старые сценарии и новый cross-stage тест. PostgreSQL tree/DAG 100000 nodes: PASS. [Машинный отчёт](consistency-1-60.checks.json) сохраняет результаты, catalog audit и SHA-256 изменённых исходников. Лог: artifacts/stage-consistency-final-quality.log.
- Финальные docs:check и git diff --check выполняются после записи отчёта. Проверка всех 178 карточек плана подтверждает устойчивые ID/ссылки/зависимости (до 176 плюс 136.1/136.2); это не реализация будущих карточек.

## Ограничения
Проверены выполненные 1–60 и их интерфейсы; planned этапы после 60 (до 176, включая 136.1/136.2) не считаются реализованными. Прочность всех будущих экспортов, production multi-replica routing, mobile/UI accessibility и пользовательская приёмка здесь не заявлены. Полная интеграция rich/nested schema и единого редактора остаётся открытой. Новые точечные regression tests уменьшают пробел между отдельными этапами, но не являются доказательством отсутствия всех возможных ошибок.
