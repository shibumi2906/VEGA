# Screenplay renderer profile
`vega-screenplay-letter-v1`, renderer 1: US Letter 612×792 pt, margins 72 pt, body 54 rows × 60 fixed cells, 12 pt Droid Sans Mono, 7.2 pt cell advance. Dialogue uses 32 cells with 16-cell indent. Pinned font bytes, SHA and Apache metadata are shipped in apps/web/public/fonts/manifest.json; no Windows fonts are distributed.

Canonical nodes are the sole content source. Page lines contain node UUID and exact UTF-16 from/to; soft wrapping never writes newlines into the AST. Newline and explicit form-feed keep their source offsets. Long dialogue splits across pages. Hidden/private notes are excluded in print profile. Continuous and page view navigate the same node/offset.

This deterministic grid profile deliberately does not claim industry Final Draft metric equivalence or PDF/PDF-A export. Font covers Latin/Cyrillic; emoji and other scripts may use visible browser fallback and require a later verified font profile. Fixed cells keep page boundaries independent of fallback metrics. Browser zoom affects display, not logical pagination. Existing prototype rendering is retained.

Production v1 locks baseline scene UUID and page block membership. Inserts receive A/B/…/AA suffixes, original scene/page labels persist, deleted pages remain blank. Overflow is split in 54-row letter pages. Content marks compare UUID/text/type, excluding line wrapping, position and visual color/date. Production sets reference immutable revision, author and date.
