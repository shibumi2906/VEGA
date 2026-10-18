# VEGA — локальная разработка на Windows, этапы 1–30

Доступны реальные аккаунты/безопасность, проекты, права/RLS, аудит, жизненный цикл и модель immutable редакций. AI и рабочие студии полного продукта ещё не реализованы.

## Подготовка

Откройте PowerShell в `C:\Users\user\Desktop\code\VEGA`. Нужны Node.js 24.18.0 и Python 3.13.2. Версии зафиксированы в `.node-version`/`toolchain.lock.json`. Глобальный pnpm менять не требуется.

Первая установка в чистой копии:

Если workspace и зависимости уже существуют, используйте их: начните с `toolchain:check` и нужной проверки. Не повторяйте bootstrap/установку при переходе между этапами без выявленной причины.

```powershell
node --version
python --version
npm.cmd install --prefix .tools/pnpm --no-package-lock --ignore-scripts --no-audit --no-fund pnpm@10.34.7
.\tools\dev\pnpm.ps1 install --frozen-lockfile
.\tools\dev\pnpm.ps1 toolchain:check
```

`.tools`, `node_modules` и `.pnpm-store` — локальные игнорируемые данные. Lockfile и workspace manifests сохраняются вместе с кодом. Если корпоративная сеть блокирует registry, требуется разрешённый доступ к `https://registry.npmjs.org/`; отключать проверку TLS не нужно. Launcher возвращает exit code pnpm. Нормальная установка не выбирает версии заново.

## Запуск

```powershell
.\tools\dev\pnpm.ps1 dev
```

Основной UI/API: `https://127.0.0.1:3443`. Перед первым запуском нужны `dev:up`, `db:bootstrap`, `db:migrate`. `dev` собирает и запускает HTTPS сервер; остановка — Ctrl+C. `dev:web` на 5173 используется для демонстрационных страниц /?prototype=studio и /?prototype=collaboration; `dev:api` на 3000 — foundation health probe. По умолчанию всё привязано к loopback; облако и внешние AI не вызываются.

API читает `HOST`/`PORT` из окружения процесса. Для другого порта задайте `$env:PORT = '3001'` перед запуском. `.env.example` — только пример переменных без секретов; автоматическая загрузка `.env` на этом этапе не реализована. Не храните реальные секреты в workspace manifests.

## Проверки

После добавления внутренних workspace-пакетов сначала выполните `pnpm build`: типы зависимостей публикуются из `dist`. Единая команда `pnpm quality` включает сборку в порядке зависимостей, типы workspace/tooling, контракты, docs/fixtures, HTTP/CRDT и реальные PostgreSQL/HTTPS/SMTP тесты. Предварительно запустите `pnpm dev:up`. Есть профили `quality:static` и `quality:integration`; отчёт — `artifacts/quality/latest.json`. Ненулевой exit любой проверки останавливает следующие шаги.

`.github/workflows/quality.yml` подготовлен; удалённый CI не запускался, remote не создавался. Браузерный `pnpm test:prototype` и визуальный рендер выполняются отдельно; workflow не объявляет их выполненными. Используется уже установленный Chrome. [Реальный API аккаунтов](identity.md) отделён от UI-прототипа.

```powershell
.\tools\dev\pnpm.ps1 lint
.\tools\dev\pnpm.ps1 typecheck
.\tools\dev\pnpm.ps1 build
.\tools\dev\pnpm.ps1 format:check
.\tools\dev\pnpm.ps1 smoke
.\tools\dev\pnpm.ps1 docs:check
.\tools\dev\pnpm.ps1 docs:test
```

Smoke запускает собранный API и Vite preview на свободных loopback-портах, запрашивает health/HTML/JS и останавливает процессы. Он проверяет каркас и не подтверждает работоспособность будущих бизнес-функций или визуальную приёмку интерфейса. Typecheck не требует запущенной БД.

Для повторной установки без сети после заполнения store: `install --frozen-lockfile --offline`. Для настоящей проверки чистой установки нужен пустой каталог назначения с теми же manifests/lockfile и сохранённым локальным store; не удаляйте произвольные каталоги ради проверки.

При несовпадении Node/pnpm установка fail-closed. Для новой версии сначала подготовьте осмысленное обновление toolchain/lockfiles и выполните проверки; не удаляйте lockfile, чтобы скрыть ошибку. Инструкции БД, CI, резервирования и production добавляются на своих этапах.
