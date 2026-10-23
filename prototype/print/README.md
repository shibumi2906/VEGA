# Универсальный технический профиль

Реализация использует существующий rendering stack; отдельный альтернативный renderer не создавался. Код: application/releases/preflight, converter/preflight/release.py. Тест: tests/integration/releases/pipeline.test.ts, команда `pnpm test:releases`. Локальный PDF/proof/PNG — artifacts/stage132.

[ADR T008](../../docs/adr/ADR-T008-print.md) фиксирует границу structural inspection / full PDF/X и согласованное разделение 132.1/132.2. Разрешённого профиля типографии и полного PDF/X validator пока нет.
