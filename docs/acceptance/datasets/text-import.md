# Текстовые импорты

TXT/paste: явная UTF-8, UTF-16LE, Windows-1251 или Windows-1252; ошибки декодирования отклоняются, автоматического угадывания нет. Непустые строки сохраняются. Paste обрабатывается как текст, HTML/JS не выполняется.

RTF: striprtf 0.0.29, BSD-3-Clause, [upstream metadata](https://pypi.org/project/striprtf/0.0.29/). Wheel SHA-256 закреплён в `apps/converter/requirements.lock`. Форматирование уплощается, destination groups header/footer/pict/object/field/footnote/annotation могут исключаться библиотекой и всегда перечисляются в unsupported, требующем подтверждения. Бинарные RTF controls отклоняются целиком. Никакие внешние объекты не открываются.

DOCX: непустые paragraphs/tables/headers/footers сохраняются. Layout таблиц, drawings/media/embedded parts и неизвестные стили явно перечисляются. External relationships не загружаются. Исходный файл остаётся неизменным в import job.
