# Fixtures видео145–156

- `control-brief.proposed.json` — конкретное предложение155:12с/3шота/720p/24fps/stereo48kHz. status=proposed, product decision/provider/model/region/cap/rightsEvidence=null. Генерация не разрешена.
- `technical-decoder.mp4` — собственный synthetic animatic из локального этапа116 (синий кадр и тон),2с/48frames/720p/24fps/mono48kHz. Файл скопирован без изменения bytes. Hash и ожидаемый профиль — `technical-decoder.json`.

Технический fixture создан до запроса о новом контрольном видео и не заменяет real provider154, продуктовый brief155 или acceptance156. `test:media-acceptance-technical` запускает existing isolated FFmpeg и реальное воспроизведение в Chrome. `test:production-preparation` проверяет отказ от непринятого brief, arithmetic/targets и отрицательные metadata cases. В `media-sample.test.ts` injected runner — явно unit fixture, не интеграция с FFmpeg. [Продолжение](../../../../docs/acceptance/scenarios/media.md).
