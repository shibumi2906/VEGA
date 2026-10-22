# Книжные экспорты

Один immutable book AST используется EPUB 3.3, DOCX и PDF. EPUB package version="3.0" соответствует [EPUB 3.3](https://www.w3.org/TR/epub-33/); проверка — [EPUBCheck 5.3.0](https://github.com/w3c/epubcheck/releases/tag/v5.3.0), установленная отдельно в `var/tools/epubcheck`, Java уже существовала. 5.4.0 дополнительно проверяет правила 3.4 и не заменяет профиль 3.3.

EPUB: language/RTL, nav anchors, note links/backlinks, cover-image, embedded PNG with alt. Нет скриптов/remote resources; untrusted text XML-escaped. Accessibility требует человеческой проверки.

DOCX: Word 2007, A4, стили Title/Heading, TOC field (обновить в Word для номеров страниц), настоящие footnotes, repeated table headers, bidi paragraphs, рисунки с alt. Шрифты задаёт профиль: Droid Sans Mono и Noto Naskh Arabic; DOCX использует установленные потребителем шрифты.

PDF: installed Chrome, A4, embedded local fonts, навигация и notes в конце книги. PDF/X и PDF/UA не заявлены. Размер отдельной очень высокой строки может требовать разбиения потребителем.

Экспорт асинхронный через fenced jobs. `works.export` требуется при создании и получении; ресурсы читаются только из clean exact asset versions своего проекта с допустимыми правами для book/всех территорий. Snapshot ресурсов и AST сохраняется в export job; изменение HEAD не меняет готовые bytes.

Проверки и ограничения: [95](../../reviews/implementation/95.md), [96](../../reviews/implementation/96.md).

Воспроизведение корпуса: `pnpm exec tsx --test --test-name-pattern '^(95|96):' tests/security/identity.test.ts`, затем `tools/testing/check-book-exports.ps1`. Для EPUBCheck используется официальный zip `https://github.com/w3c/epubcheck/releases/download/v5.3.0/epubcheck-5.3.0.zip`, SHA256 `6c07e68584b2e2ce2f89fe06e1246dfead3eb36b46b340e7d93524f29dcff6c5`; распаковать в `var/tools/epubcheck`. Скрипт не скачивает и не заменяет инструменты автоматически.
