# Профили выпуска v1

`production_profile_versions` immutable: изменение создаёт revision ID/version/canonical hash с expectedVersion. Исторический manifest должен ссылаться на exact revision/hash, не на «последний profile». UI — «Профили цифрового и печатного выпуска». Изменение версии не обновляет прежние документы/manifest автоматически.

Digital/print: размеры PDF sheet и trim в mm, bleed/safe в mm, PPI, embedded fonts, minimum line, marks, color space. Print дополнительно требует PDF/X version, ICC name/SHA-256, OutputIntent, maximum ink, printer name/spec version и exact clean asset с требованиями типографии. Поля unknown хранятся null; неполный/некорректный профиль имеет configurationReady:false. Digital renderer пока sRGB. Media constraints включаются отдельно: duration, even pixel sizes, rational FPS, H264 и sample rate. Неуказанные обязательные значения блокируют конфигурацию.

`configurationReady` означает только полноту параметров профиля. `printReady` всегда false на этом этапе: конкретный файл ещё должен пройти production preflight/PDF/X/ICC/OutputIntent/PPI/font/ink/marks checks следующих этапов. Синтетический hash или заполненный редактор не доказывают реальные данные ICC и не заменяют требования типографии. ICC файл не скачивается автоматически из интернета. Для реального печатного выпуска требуется предоставленный профиль типографии; такого профиля в этом диапазоне нет.

Stage130 PDF — цифровой RGB preview, без заявления PDF/X/CMYK. Профиль131 не переписывает его задним числом. Реальное применение output profile/production rendering и выпуск продолжаются последующими карточками плана.
