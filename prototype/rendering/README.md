# Эксперимент рендера

Использовать bundled Python, путь которого возвращает Codex workspace dependency loader. В данном окружении он находится в `C:/Users/user/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe`. Установленный отдельно FontTools 4.60.1 лежит в игнорируемом `.tools/rendering`; EPUBCheck 5.3.0 — `.tools/epubcheck`. Исходные Roboto/Noto переиспользованы из Android Studio; их SHA и лицензии записаны в `font-origins.json`. Эти пути — зависимости локального эксперимента, не конфигурация облачного deployment.

1. `python prototype/rendering/build.py` из bundled runtime создаёт AST, DOCX, HTML, EPUB и извлечённую EPUB-главу в `artifacts/stage-14`. Первая статическая инстанциация CJK занимает несколько минут; `--reuse-fonts` повторно использует уже проверенное подмножество для этой же пробы. Для другого AST создавать свежий corpus/font cache.
2. `powershell -File prototype/rendering/render-word.ps1` либо вызов скрипта из текущего PowerShell экспортирует только созданный DOCX отдельным скрытым Word.
3. `node prototype/rendering/pdf.mjs` создаёт Chromium PDF. `node prototype/rendering/epub-preview.mjs` показывает именно извлечённый EPUB/CSS/fonts и сохраняет его снимок.
4. `java -jar .tools/epubcheck/epubcheck-5.3.0/epubcheck.jar artifacts/stage-14/sample.epub`.
5. Poppler `pdftoppm -scale-to 1300 -png artifacts/stage-14/sample.pdf artifacts/stage-14/chromium`; аналогично `word.pdf`. Открыть все страницы и проверить таблицу, Arabic URL, CJK и Ethiopic.

Не объявлять Word 2007, EPUB preview и обычный PDF доказательством современных production-профилей. Ограничения зафиксированы в [ADR](../../docs/adr/ADR-T006-rendering.md).
