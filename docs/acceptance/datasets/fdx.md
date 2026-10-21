# Фактическая матрица FDX

Дата: 2026-10-21. Корпус: `tests/fixtures/import/fdx/profile.fdx`, синтетический, создан для VEGA.

| Профиль | Проверено | Результат |
| --- | --- | --- |
| UTF-8 FinalDraft/Content/Paragraph/Text | Docker import/export/import | Типы, текст, ID, Number сохраняются |
| DualDialogue | Две вложенные группы | Структура сохраняется |
| Text Style/RevisionID | Атрибуты и Revisions extension | Сохраняются как данные |
| Vendor custom XML | Paragraph/root extension | Сохраняется, unsupported явно указан |
| XXE file/http, повреждённый XML | Негативный корпус | Отклонён |
| Final Draft desktop | Не запускался | Совместимость не подтверждена |

Команда и границы: [отчёт этапа 65](../../../reviews/implementation/65.md).
