# Корпус текстового PDF

Синтетический `tests/fixtures/import/pdf/profile.pdf`: 2 страницы, 10 размеченных строк, повторяющийся header, 2 scene headings, 2 character cues, 2 dialogue lines и 2 actions. Воспроизводится build.py на существующем host pypdf; runtime — pypdf 6.21.1 (BSD-3-Clause, pinned wheel hash).

Порог type accuracy ≥0,8. Фактически text recall 1,0, type accuracy 8/10 (0,8): обе dialogue lines остаются неоднозначными actions с обязательным low-confidence review. Headers сохранены notes. Геометрия — оценка baseline/font size, не точные glyph boxes. Порядок top-to-bottom/left-to-right всегда требует проверки.

[Измерения](../../../reviews/implementation/68.checks.json). [Ограничения API библиотеки](https://pypdf.readthedocs.io/en/stable/user/extract-text.html). Это не метрика произвольных PDF или восстановления типографики. Textless pages требуют OCR; encrypted/corrupt/oversized документы отклоняются без revision.
