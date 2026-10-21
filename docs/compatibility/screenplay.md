# Screenplay renderer profile
`vega-screenplay-letter-v1`, renderer 1: US Letter 612×792 pt, margins 72 pt, body 54 rows × 60 fixed cells, 12 pt Droid Sans Mono, 7.2 pt cell advance. Dialogue uses 32 cells with 16-cell indent. Pinned font bytes, SHA and Apache metadata are shipped in apps/web/public/fonts/manifest.json; no Windows fonts are distributed.

Canonical nodes are the sole content source. Page lines contain node UUID and exact UTF-16 from/to; soft wrapping never writes newlines into the AST. Newline and explicit form-feed keep their source offsets. Long dialogue splits across pages. Hidden/private notes are excluded in print profile. Continuous and page view navigate the same node/offset.

This deterministic grid profile deliberately does not claim industry Final Draft metric equivalence or PDF/PDF-A export. Font covers Latin/Cyrillic; emoji and other scripts may use visible browser fallback and require a later verified font profile. Fixed cells keep page boundaries independent of fallback metrics. Browser zoom affects display, not logical pagination. Existing prototype rendering is retained.

Production v1 locks baseline scene UUID and page block membership. Inserts receive A/B/…/AA suffixes, original scene/page labels persist, deleted pages remain blank. Overflow is split in 54-row letter pages. Content marks compare UUID/text/type, excluding line wrapping, position and visual color/date. Production sets reference immutable revision, author and date.

# Экспорт сценария

Экспорт читает immutable revision, сохраняет source hash, профиль и результат в отдельном job. Получение артефакта повторно проверяет доступ к work. Исходный approved объект не меняется. Worker использует существующие lease/fencing и очередь; запуск — `pnpm worker:once -- --organization UUID --user UUID`.

DOCX: OOXML ZIP, Letter, Courier New 12 pt (шрифт предоставляет офисный движок), поля 72 pt. Фиксированные строки и 52 строки на странице оставляют место для номера. Title — отдельная страница. Production добавляет номера сцен и звёздочки изменений при наличии baseline. Hidden notes и скрытые поддеревья исключаются всегда; обычные notes — по явному профилю. Снимок/profile не изменяются рендерером. DOCX не включает макросов, внешних отношений или вложений.

Локальная визуальная совместимость проверяется установленным Word 2007; это не доказательство идентичной пагинации всех офисных движков. Переносы в этом профиле по ячейкам, dual dialogue линеаризуется. Полная rich/nested интеграция редактора остаётся ограничением предыдущих этапов.

RTF использует ASCII control words и signed UTF-16 Unicode escapes с fallback, TXT и JSON — UTF-8 без BOM. RTF/TXT передают весь непустой экспортируемый текст; форматирование и дерево в них не восстанавливаются. JSON канонизирует весь экспортируемый AST, custom data и layout/profile. Hidden исключается также из JSON. Проверен emoji surrogate round-trip через striprtf; parser нормализует UTF-16 пары строго.

PDF: существующий локальный Chrome/Playwright, сеть заблокирована маршрутизацией и CSP, HTML только из escaped AST, лимиты страниц/времени. DroidSansMono (Apache-2.0) и NotoNaskhArabic (OFL-1.1) включены с лицензиями в packages/rendering/fonts. Фактические Chromium/font hashes входят в toolchain. PDF/X не заявлен. CSV RFC4180, UTF-8 BOM; потенциальные формулы получают apostrophe prefix перед quoting. Числа 2A/2B остаются текстовыми. Production baseline распределяет overflow на A/B/C страницы с ёмкостью export profile 52 строки.
