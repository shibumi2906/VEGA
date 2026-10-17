# ADR-T001 — инструменты и минимальный workspace

Дата: 17 октября 2026 года. Решение этапа 1; статус проверок — в `reviews/implementation/1.md`.

Рабочая среда: установленный Node.js 24.18.0 и Python 3.13.2. JS workspace — pnpm 10.34.7. Системный pnpm 11.25.0 не заменяется: локальный launcher использует закреплённый pnpm 10. Отдельные web/api packages, TypeScript strict, явный compile API через tsc и Vite build web. PostgreSQL, Python-конвертер и облако появятся в следующих этапах; минимальный API health не является readiness БД.

Точные версии, engines, лицензии и integrity прямых инструментов/зависимостей находятся в `toolchain.lock.json`; вся транзитивная установка — в `pnpm-lock.yaml`. Registry-метаданные запрашивались явно. Нормальная установка не запускает resolver и не выбирает новые версии. `resolve-toolchain.mjs` — отдельная maintenance-команда: её повторный запуск требует проверки diff, лицензий и повторной установки/сборки.

Сохранены выбранные направления React 19, NestJS 11/Fastify 5, TypeScript 5 и pnpm 10. Для Vite закреплена ветка 7. ESLint 9 registry пометил deprecated/unsupported; выбран ESLint 10 с совместимым typescript-eslint 8. Это техническое обновление инструментов без изменения продуктового объёма. Прямые лицензии выбранного набора — MIT/Apache-2.0; коммерческих runtime-сервисов на этом этапе нет.

Native build lifecycle разрешён только для esbuild, необходимого Vite/tsx. Остальные install scripts не разрешены автоматически. `engine-strict`, `strict-peer-dependencies`, точные версии и frozen-lockfile позволяют заметить несовместимое окружение/manifest до сборки. Глобальные версии и системные настройки не меняются.

Альтернативы: использование системного pnpm 11 отклонено ради воспроизводимого профиля 10; отдельный CLI Nest/Nx/Turbo не нужен для двух минимальных пакетов. CommonJS API не выбран: ESM/NodeNext согласованы с явными `.js` импортами после tsc. Nest compile сохраняет decorator metadata; ранний dev launcher не заменяет проверку compiled runtime.

Пересмотр: официальное окончание поддержки, security release, несовместимость зависимостей или измеренное ограничение. Смена версии — отдельное изменение pin/lockfiles с повтором проверок. Совместимость проверяется фактической установкой, lint/typecheck/build и запуском собранных приложений; наличие этого ADR само по себе не означает PASS.

Источники: [Node.js releases](https://nodejs.org/en/about/previous-releases), [Fastify v5](https://github.com/fastify/fastify/blob/main/docs/Guides/Migration-Guide-V5.md), [Vite](https://vite.dev/guide/), [pnpm compatibility](https://github.com/pnpm/pnpm.io/blob/main/docs/installation.md), а также ссылки на metadata каждой точной версии в toolchain.lock.json.
