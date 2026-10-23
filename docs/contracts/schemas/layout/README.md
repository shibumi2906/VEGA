# Layout document v1

Нормативная исполняемая проверка — packages/domain/src/layout/index.ts, `validateLayout`. Хранимые координаты/size/safe/bleed/grid/guides — mm, typography — pt; `millimeters` конвертирует pt/in без округления. Page/spread/master IDs и style/story/frame IDs уникальны внутри документа. Next-frame links принадлежат одной story, без cycles/merges и с одним head. Exact revision/node/translation target/asset refs повторно разрешаются сервером через scoped ACL.

Immutable `layout_versions` хранит весь versioned document/hash. Locked spread запрещает обычный save её геометрии/flow/content и общих style/master/story/size dependencies. Явный unlock создаёт новую рабочую версию, не меняет исторический locked snapshot. Схема [document.schema.json](document.schema.json) задаёт envelope; bounds/refs/flow semantics проверяет validateLayout и application Layouts.inspect.
