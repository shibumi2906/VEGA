# Совместимость визуальных и учебных студий

## Форматы и единицы

| Студия | Конечный output | Профиль |
| --- | --- | --- |
| Comic/manhwa | PDF; PNG pages ZIP; web index/chunks ZIP; editable manifest/resources ZIP | Comic mm, manhwa px; текст/RTL отдельным layer, artwork не зеркалируется при выборе языка |
| Coloring | SVG, PNG, PDF | mm; PNG72–1200ppi, pHYs; сохранены paths/raster/line width и sides intent |
| Products | Production SVG, PNG, PDF; отдельный mockup SVG | mm/in без изменения geometry; print/trim/safe/cut/bleed; explicit mirror; sRGB working space |
| Education | Раздельные canonical learner/teacher JSON artifacts | Teacher дополнительно works.approve; PDF/DOCX относятся к111 |

## Проверки и воспроизведение

`pnpm quality` выполняет build/type/lint/format/contracts и реальный security/E2E profile. Targeted: `pnpm exec tsx --test --test-name-pattern '^(99|100|104|105|106|107|108|109|110):' tests/security/identity.test.ts`. Pure lettering: `pnpm exec tsx --test tests/e2e/comics.spec.ts`; independent SVG/security/PPI: `python -X utf8 -m unittest discover -s tests/integration/studios -p preflight_test.py -v`. Нужны существующие local services и converter `vega-converter:local` из `infra/containers/converter.Dockerfile`, Chrome и Poppler. Среда и журналы зафиксированы в отчёте диапазона.

SVG хранит точные mm; Chrome PDF округляет media size до pixel/point grid (наблюдаемое отклонение менее0.5mm), PNG dimensions допускают2px округления. PDF визуально проверяется через `pdftoppm`, boxes/physical size — `pdfinfo -box`; ZIP — stdlib zipfile. Два встроенных шрифта DroidSansMono/NotoNaskhArabic со старыми hashes/licenses используются renderer, проверка glyphs по cmap, фактические bounds текста/контуров — Chrome. Missing glyph и overflow блокируют artifact.

## Ограничения

Comic PNG ограничен20M pixels/16000px на сторону, до200 containers; для больших лент разделить chunks. Mixed-size comic PDF отклоняется, разные chunks сохраняются web/PNG. Vector PNG ограничен20M pixels; physical SVG/PDF остаются отдельными output. Renderer output не более16MiB.

sRGB — рабочее пространство. PDF/X/CMYK/специальный ICC типографии не заявлены; CMYK экспорт отклоняется. PNG raster overlays сохраняют исходные pixels, назначение PPI не повышает native detail. Print-side profile не управляет принтером. Точный closure/min feature preflight относится к absolute polygons; curves/relative/raster требуют approver review с reason в immutable manifest. Автоматическая трассировка не выполняется.

Учебные literal leak/schema/rubric checks не заменяют педагогический/возрастной/accessibility review. Local Fake генерирует синтетические proposals, teacher regeneration не меняет approved learner. Статусы verified не означают accessibility certification или пользовательскую приёмку.
