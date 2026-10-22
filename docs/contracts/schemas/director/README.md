# Режиссёрский контракт v1

`document.schema.json` совпадает с `directorDocumentSchema` domain и схемой API; test 83 проверяет совпадение. `revisionId` — immutable director document ID; `source.revisionId` — точная work revision, `source.hash` — её canonical hash. `source.branchId` принадлежит этой revision. Никаких HEAD refs.

Scene: stable source scene ID, number/title/summary/beat/function/characters/timeOfDay/environment/arcs/gags/skipReason/shots. Shot: stable ID, sceneId, sourceNodeIds, number/location/camera/action/startMs/durationMs/overlapMs/sound/characters/beat/comments. Camera: size/position/composition/angle/movement/lens/montage. Sound: id/kind/track/text/notes/assetVersionId/startMs/durationMs. Sound kind — speech/music/fx. Production notes и episode находятся в документе.

`endMs=startMs+durationMs` вычисляется; target не переписывается пересчётом. Sound offsets относятся к кадру. Переход разрешён только при profile=overlap и точном совпадении overlapMs; gap/overlap/transition/completeness — отдельные issues. API и все экспорты используют domain directorTiming.

AC-04 field list: сцена/кадр, локация, камера, действие, время, звук, персонажи, бит и комментарий присутствуют в directorView и DOCX/PDF. CSV хранит camera_json/sound_json/source_blocks_json/characters_json/scene_metadata_json; это таблица для обмена, восстановление полного документа — через canonical JSON `{schemaVersion,document,timing}`. Formula-like cells получают apostrophe prefix. JSON document сохраняет все вложенные поля.

Маршруты: `/v1/projects/:projectId/works/:workId/branches/:branchId/director` (GET/POST), `/draft`, `/generate`, `/proposals`, `/exports`; `/v1/director/proposals/:id` и `/decision`; `/v1/director/exports/:id`. Все private, с текущими work grants; POST с expectedVersion требует If-Match. Worker использует lease/fencing. Генерация — proposed, принятие создаёт working director head, никогда approved.
