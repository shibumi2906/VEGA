# Narrative AST v1

[Condition schema](conditions.schema.json) фиксирует форму дерева и effects. Type checker в packages/domain/src/narrative/conditions.ts дополнительно проверяет variables, типы операндов, enum membership, bounded integer/string, exact keys, boolean root, AST depth≤32 и nodes≤2000. JSON Schema сам не доказывает типы выражений и не исполняет их.

Definitions: boolean initial, integer min/max/initial (safe integer, ±1000000), enum finite values/initial, string maxLength/initial (≤1024). Имена не допускают prototype keys. Condition вычисляется по состоянию до перехода. Effects set/increment/decrement выполняются по порядку в копии; ошибка bounds/type/unknown var отвергает весь переход. Вызовов eval/Function/SQL/сети нет. Fixtures: tests/fixtures/studios/narrative/conditions.json.

## Portable package v1

[Package schema](package.schema.json) задаёт versioned JSON envelope. Manifest связывает immutable source revision и canonical SHA-256 graph/expectations; hashes проверяют целостность, не являются подписью автора. `verifyNarrativePackage` дополнительно проверяет exact keys, typed variables/conditions/effects, same-graph refs, complete bounded analysis и каждый golden path от initial state до указанной ending с точным ожидаемым state. Нужен хотя бы один golden path; полный перебор пользовательских сценариев этим не заявлен.

После `pnpm build` независимый CLI consumer запускается так: `node node_modules/tsx/dist/cli.mjs tools/acceptance/narrative-consumer.ts artifacts/stage121/narrative.json`. Он не обращается к БД/серверу, ограничивает файл 8 MB, возвращает JSON с `valid`, manifest и результатами paths; повреждение или несовместимая версия дают exit 1. JSON/HTML/PDF выпускаются через общий fenced studio worker только из approved revision с `works.export`. HTML/PDF читаемы человеком, JSON предназначен для импорта; игровой runtime не создан.
