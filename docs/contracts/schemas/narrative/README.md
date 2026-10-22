# Narrative AST v1

[Condition schema](conditions.schema.json) фиксирует форму дерева и effects. Type checker в packages/domain/src/narrative/conditions.ts дополнительно проверяет variables, типы операндов, enum membership, bounded integer/string, exact keys, boolean root, AST depth≤32 и nodes≤2000. JSON Schema сам не доказывает типы выражений и не исполняет их.

Definitions: boolean initial, integer min/max/initial (safe integer, ±1000000), enum finite values/initial, string maxLength/initial (≤1024). Имена не допускают prototype keys. Condition вычисляется по состоянию до перехода. Effects set/increment/decrement выполняются по порядку в копии; ошибка bounds/type/unknown var отвергает весь переход. Вызовов eval/Function/SQL/сети нет. Fixtures: tests/fixtures/studios/narrative/conditions.json.
