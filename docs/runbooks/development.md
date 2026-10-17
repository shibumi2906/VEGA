# VEGA — локальная разработка на Windows, этап 1

Пока доступны только базовая web-страница и API `/health`. Вход, проекты, БД, AI, Carbon и рабочие студии ещё не реализованы.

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

Web: `http://127.0.0.1:5173`. API: `http://127.0.0.1:3000/health`. Остановка — Ctrl+C. Отдельно можно запускать `dev:web` и `dev:api` в двух терминалах. По умолчанию всё привязано к loopback; облако и внешние AI не вызываются.

API читает `HOST`/`PORT` из окружения процесса. Для другого порта задайте `$env:PORT = '3001'` перед запуском. `.env.example` — только пример переменных без секретов; автоматическая загрузка `.env` на этом этапе не реализована. Не храните реальные секреты в workspace manifests.

## Проверки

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
