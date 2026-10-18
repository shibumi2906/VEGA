# ADR T006 Рендер текста

Дата: 17 октября 2026 года. Статус: технический выбор по тестовому AST; выпускные профили требуют последующих проверок.

Единый AST содержит главу книги, диалог, таблицу кадров и Arabic/CJK/Ethiopic. Python-docx создаёт DOCX; HTML/CSS и Chromium создают обычный PDF; стандартный ZIP/XML создаёт EPUB 3.3. EPUB проверяется EPUBCheck 5.3.0. Все конечные файлы реально созданы; страницы DOCX через Word/PDF/Poppler, Chromium PDF и извлечённая EPUB-глава просмотрены визуально. Это не PDF/X и не проверка всех 19 языков.

Использованы существующие bundled Python/docx/Poppler, Chrome, Word 2007, Java и шрифты Android Studio. Установлены только отсутствующие FontTools 4.60.1 и EPUBCheck. Первичная попытка render_docx.py показала отсутствие LibreOffice; вместо утверждения о проверке его отсутствующим движком выполнен реальный Word ExportAsFixedFormat. SaveAs и CFF/CFF2 оказались ненадёжны в старом Word: для подмножества CJK подготовлены TrueType-контуры. Смешанный URL в RTL DOCX требует явного LTR embedding; пропущенные глифы латиницы в Naskh покрывает отдельный Roboto-run. Шрифтовый subset включает также подписи таблицы.

Основной PDF использует четыре вложенных VEGA-подмножества Roboto/Noto без системного fallback, что проверено по PDF resource font names. Word 2007 применяет системный CJK fallback Mincho/SimSun даже при наличии вложенного шрифта; отсутствие квадратов проверено, но пиксельное совпадение с Chromium и переносимость Word-профиля этим не доказаны. Такой Word используется как локальная совместимость, не как облачный renderer. Для production DOCX нужны современные офисные движки и расширенный корпус в этапе экспортов.

Лицензии и SHA-256 исходных шрифтов записаны в `prototype/rendering/font-origins.json`; полные OFL/Apache и исходные copyright включаются в EPUB. Подмножества переименованы. Никакие Windows-шрифты не распространяются как ресурсы продукта. Прототип не принимает пользовательский HTML; изоляция production-рендера и ограничения ресурсов появятся в соответствующих этапах.

Основания: [EPUBCheck 5.3.0](https://github.com/w3c/epubcheck/releases/tag/v5.3.0), [лицензия Noto Ethiopic](https://github.com/notofonts/ethiopic/blob/main/OFL.txt).
