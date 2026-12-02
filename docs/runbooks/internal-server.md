# Внутренний сервер VEGA: Linux, HTTPS, 1–2 приглашённых пользователя

Это отдельный профиль запуска существующего приложения на одном Linux-сервере.
Пользователи входят по приглашению и работают с правами командного режима.
Открытой регистрации нет. Завершать облачные этапы 145–156 для этого запуска не требуется.
Файлы служб и конфигурации находятся в `infra/server`, код запуска — в `tools/server`.
Профиль требует проверки на выбранном сервере; наличие этих файлов не означает, что установка уже выполнена.

## Схема и данные

Caddy на хосте принимает HTTPS и проксирует HTTP/WebSocket на `127.0.0.1:3000`.
Адрес внутреннего сервиса — `https://vega.vcpath.us`. Перед приложением стоят два барьера:
список разрешённых публичных IP и basic auth. После них пользователь входит в личный аккаунт VEGA.
Пользовательский вход и получение писем не требуют SSH-туннеля.
Приложение принимает forwarded IP только от `127.0.0.1`; не выставляйте его HTTP-порт наружу.
PostgreSQL, MinIO и Mailpit используют существующий Compose и слушают только loopback.
API и worker работают непосредственно на хосте, конвертеры запускаются в Docker по запросу.

Для совместимости сохраняются имя базы `vega_dev`, роли `vega_*`, Compose project `vega-dev`
и каталог ключей `var/dev`. Слово `dev` в этих именах не включает локальное ослабление прав.
Серверный launcher **не** включает `localWorkspace` и `localPasswordOnly`.
Существующие данные переносите комплектом: три Docker volume и секреты из `var/dev`.
Не копируйте ключи другого экземпляра поверх существующей базы.

## Подготовка хоста

Команды рассчитаны на systemd, клон в `/opt/vega`, служебного пользователя `vega`
и Node по `/usr/bin/node`. Если пути отличаются, измените оба unit-файла и backup-скрипт до установки.
Установите Git, Node **24.18.0**, Python **3.13.2**, Docker Engine с Compose v2,
OpenSSL, Google Chrome и Caddy. Версии сред сверяйте с `toolchain.lock.json`.
У Node должен быть доступ к registry при установке и к ИИ-провайдерам во время работы.
Начальные ресурсы из README — ориентир, фактическое потребление проверьте на ваших документах.

От имени администратора создайте служебного пользователя, если его ещё нет:

```bash
sudo useradd --system --user-group --home-dir /opt/vega --shell /usr/sbin/nologin vega
sudo usermod -aG docker vega
sudo install -d -o vega -g vega -m 750 /opt/vega
# Клонируйте выбранный remote в /opt/vega под пользователем vega.
```

Далее все команды до раздела systemd выполняются от `vega` из `/opt/vega`.
Например, администратор может открыть служебную оболочку: `sudo -u vega -H bash`.
Для нового клона выполните:

```bash
cd /opt/vega
npm install --prefix .tools/pnpm --no-package-lock --ignore-scripts --no-audit --no-fund pnpm@10.34.7
node .tools/pnpm/node_modules/pnpm/bin/pnpm.cjs install --frozen-lockfile
node node_modules/pnpm/bin/pnpm.cjs toolchain:check
node node_modules/pnpm/bin/pnpm.cjs build
node node_modules/pnpm/bin/pnpm.cjs test:server
mkdir -p var/server
cp infra/server/server.env.example var/server/server.env
chmod 700 var/server
chmod 600 var/server/server.env
```

В примере `VEGA_PUBLIC_ORIGIN=https://vega.vcpath.us`, **без завершающего `/`**.
`VEGA_SERVER=1` выбирает серверную конфигурацию в операторских командах.
`VEGA_PORT` — внутренний HTTP-порт; он должен совпадать с upstream в Caddyfile.
`DATABASE_URL`, произвольные S3 endpoints и внешняя SMTP-почта этим профилем не настраиваются.
Здесь намеренно используется один хост с фиксированными loopback-зависимостями.
Почта Brevo подключается через HTTPS API, SMTP-пароль не используется. Заполните в защищённом
`var/server/server.env` следующие поля:

| Переменная | Значение |
|---|---|
| `VEGA_MAIL_TRANSPORT` | `brevo` для отправки; `mailpit` для явного локального перехвата. |
| `VEGA_BREVO_API_KEY` | Секретный API-ключ вашего Brevo. Только на сервере, не в Git. |
| `VEGA_MAIL_FROM_EMAIL` | Подтверждённый в Brevo адрес отправителя; пример `vega@vcpath.us` нужно проверить в аккаунте. |
| `VEGA_MAIL_FROM_NAME` | Имя отправителя, например `VEGA`. |

В аккаунте Brevo подтвердите отправителя/домен и настройте предложенные им DNS-записи.
Выбранный `brevo` без ключа или корректного отправителя завершит запуск ошибкой; скрытого
переключения на Mailpit нет. Старые установки без `VEGA_MAIL_TRANSPORT` сохраняют Mailpit,
поэтому при обновлении явно добавьте настройки Brevo. Приглашения, сброс пароля и уведомления
используют один адаптер в приложении и операторских командах.

## База, файлы и конвертеры

Для **новой** установки скачайте закреплённые образы и создайте зависимости:

```bash
docker pull postgres@sha256:742f40ea20b9ff2ff31db5458d127452988a2164df9e17441e191f3b72252193
docker pull minio/minio@sha256:14cea493d9a34af32f524e538b8346cf79f3321eff8e708c1e2960462bd8936e
docker pull axllent/mailpit@sha256:94f6b70c1436defae6799d9ac7ff0eeff9540465b842026d5cdb018f1c0234ea
node node_modules/pnpm/bin/pnpm.cjs dev:up
node node_modules/pnpm/bin/pnpm.cjs db:bootstrap
node node_modules/pnpm/bin/pnpm.cjs db:migrate
node --env-file=var/server/server.env --import tsx tools/server/init.ts
docker compose --project-name vega-dev --env-file var/dev/services.env \
  -f infra/compose/compose.dev.yaml -f infra/server/compose.server.yaml up -d --wait
docker build -f infra/containers/converter.Dockerfile -t vega-converter:local .
docker build -f infra/containers/media.Dockerfile -t vega-media:local .
node node_modules/pnpm/bin/pnpm.cjs exec playwright install chrome
chmod -R go-rwx var/dev
```

Если устанавливаете Chrome системным пакетным менеджером, этот шаг выполняет администратор.
Для переноса существующей среды сначала восстановите volumes и ключи по инструкции ниже;
не создавайте новую пустую среду поверх переносимых данных. `server:init` сохраняет существующие
ключи и выдаёт ошибку для повреждённого ключа, а не заменяет его. При обычном запуске ключи не создаются.

Проверка запуска в терминале:

```bash
node --env-file=var/server/server.env --import tsx tools/server/start.ts
# Во втором терминале:
curl --fail http://127.0.0.1:3000/ready
```

`/ready` проверяет обе роли подключения к базе и доступность MinIO. Он не проверяет worker,
оплату ИИ, качество экспорта или резервную копию.

## HTTPS и службы

Направьте DNS `vega.vcpath.us` на сервер. Этот профиль предполагает **прямое соединение с Caddy**:
без CDN и дополнительного прокси перед ним. Проверяется реальный IP соединения (`remote_ip`),
подделанный `X-Forwarded-For` не даёт доступ. Если нужны IPv6-подключения, настройте AAAA-запись
и добавьте соответствующие публичные IPv6-адреса команды в список.

От администратора установите конфигурации:

```bash
sudo install -o root -g caddy -m 640 /opt/vega/infra/server/Caddyfile /etc/caddy/Caddyfile
sudo install -o root -g caddy -m 640 /opt/vega/infra/server/vega-access.caddy.example /etc/caddy/vega-access.caddy
caddy hash-password
sudoedit /etc/caddy/vega-access.caddy
```

Команда `caddy hash-password` интерактивно принимает выбранный пароль. Вставьте полученный
bcrypt-хеш вместо `REPLACE_WITH_CADDY_PASSWORD_HASH`; открытый пароль в конфигурации не хранится.
Замените loopback-адреса в `@outside not remote_ip ...` на реальные публичные адреса команды
(например, отдельные IPv4 с `/32`, IPv6 с `/128` или согласованные CIDR).
Можно добавить отдельное имя и хеш для каждого из двух пользователей в `basic_auth`.
Исходный шаблон запрещает все внешние подключения и требует заменить хеш до запуска.
Не добавляйте `0.0.0.0/0`, `::/0` или весь диапазон адресов посредника для обхода ограничений.
При смене внешнего IP администратор обновляет файл и перезагружает Caddy через SSH.

Проверьте конфигурацию и включите службы:

```bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl enable --now caddy
sudo systemctl reload caddy
sudo install -m 644 /opt/vega/infra/server/vega.service /etc/systemd/system/
sudo install -m 644 /opt/vega/infra/server/vega-worker.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now vega vega-worker
sudo systemctl status vega vega-worker --no-pager
```

Остановите ручной процесс приложения перед запуском службы. Откройте в firewall HTTPS,
HTTP для выдачи/обновления сертификата Caddy и свой SSH-доступ. Не открывайте порты
3000, 15432, 19000, 19001, 11025 и 18025. Caddy должен работать на этом же хосте.
Его стандартный `reverse_proxy` поддерживает WebSocket и forwarded-заголовки.
Сначала выполняется IP-проверка, затем basic auth. Это относится к интерфейсу, API, ресурсам,
страницам приглашений и WebSocket. Внешний заголовок `Authorization` удаляется перед приложением;
cookies личного аккаунта и `Origin` сохраняются.

Логи: `sudo journalctl -u vega -u vega-worker --since today`.
API пишет маршрут, статус, время и correlation ID, без тела запроса, URL, cookies и ключей.
Настройте ограничение размера journal штатными средствами хоста.

## Первый аккаунт и приглашения

Под `vega` из `/opt/vega` создайте первый аккаунт:

```bash
node --env-file=var/server/server.env --import tsx tools/operator/bootstrap-admin.ts --email owner@example.org
```

При `VEGA_MAIL_TRANSPORT=brevo` письмо приходит в указанный ящик и содержит ссылку на
`https://vega.vcpath.us`. Откройте её с разрешённого IP, введите выданные администратором
данные basic auth, задайте пароль личного аккаунта и настройте MFA в интерфейсе.
Сохраните коды восстановления. Администратор приглашает ещё 1–2 пользователей из интерфейса;
их приглашения и ссылки восстановления тоже отправляются через Brevo.

При явном `VEGA_MAIL_TRANSPORT=mailpit` письма остаются в закрытом Mailpit. Это запасной режим
для администратора: на своём компьютере можно открыть туннель:

```bash
ssh -L 18025:127.0.0.1:18025 SERVER_USER@SERVER
```

Зайдите на `http://127.0.0.1:18025` и передавайте приглашения каждому отдельно закрытым сообщением.
Не публикуйте Mailpit. Basic auth — дополнительный барьер, а не замена отдельных аккаунтов VEGA.
Реальную доставку Brevo проверьте на своём приглашении; тесты адаптера не отправляют письма.

В серверном режиме действуют командные права: проверьте выдачу участнику членства в нужном
проекте и разрешений через существующий интерфейс управления доступом. Автоматического доступа
личной локальной среды здесь нет. Старые данные сохраняются, но локальный доступ сам по себе
не заменяет командные разрешения.

## Какие функции обрабатывает worker

Текстовая мастерская и её доработка используют существующий реальный адаптер через API.
Серверный worker обрабатывает экспорты сценария, режиссёрского плана, книги и студий, сборку выпуска,
реальные задания изображений Gemini и служебный checksum. Для PDF нужен установленный Chrome;
для импорта/OCR и обработки медиа — собранные Docker-образы.
Worker обновляет lease долгого задания и после остановки дожидается текущей обработки в пределах
таймаута службы. Потерянные внешние операции требуют сверки, а не автоматической повторной оплаты.

Старые queued-пути `ai.generate`, `director.generate`, `localization.translate`, генерации раскрасок/
учебных материалов и `distribution.send` в этом профиле не объявляются рабочими:
worker завершает их ошибкой `schema` и пишет `unsupported_server_job` в журнал.
Он не подменяет провайдера имитацией. Это ограничение не отключает текстовую мастерскую.
Сохраните в инструкции тестировщикам только проверенные вами сценарии.

## Резервные копии и восстановление

Есть простой холодный backup с коротким перерывом работы. Он останавливает API/worker
и зависимости, копирует три volume, секреты, серверную конфигурацию (включая ключ Brevo)
и оба файла Caddy, затем возобновляет службы.
Каталог копий содержит все данные и ключи; доступен только root. Храните дополнительную копию
вне сервера защищённым способом. Автоматической ротации нет: следите за местом и удаляйте старые
копии только после проверки новых. На время обновления выключайте backup timer.

```bash
sudo install -d -m 700 /var/backups/vega
sudo bash /opt/vega/infra/server/backup.sh /var/backups/vega
sudo install -m 644 /opt/vega/infra/server/vega-backup.service /etc/systemd/system/
sudo install -m 644 /opt/vega/infra/server/vega-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now vega-backup.timer
```

Таймер запускается ежедневно в **04:00 по времени Иерусалима**. Успешная копия содержит
`COMPLETE` и `SHA256SUMS`; проверьте `sha256sum -c SHA256SUMS` в её каталоге.
При ошибке перезапуск служб всё равно выполняется; незавершённый каталог без `COMPLETE` не используйте.

Первое восстановление выполните на **отдельном пустом сервере**, не поверх работающих данных:

1. Установите зависимости, получите исходники commit из `commit.txt`, соберите приложение
   и загрузите те же Docker-образы. Службы пока не запускайте.
2. Проверьте checksum копии. Создайте три отсутствующих volume с точными именами
   `vega-dev_postgres-data`, `vega-dev_object-data`, `vega-dev_mail-data`. Перед распаковкой
   убедитесь, что каждый целевой volume новый и пустой.
3. Распакуйте соответствующий архив в каждый volume с сохранением владельцев. Пример для базы
   (подставьте абсолютный путь к каталогу копии вместо `BACKUP`):

   ```bash
   docker run --rm --network none --entrypoint tar \
     --mount type=volume,src=vega-dev_postgres-data,dst=/target \
     --mount type=bind,src=BACKUP,dst=/backup,readonly \
     postgres@sha256:742f40ea20b9ff2ff31db5458d127452988a2164df9e17441e191f3b72252193 \
     -xzf /backup/postgres-data.tar.gz -C /target
   ```

4. Скопируйте файлы `secrets/*` в `/opt/vega/var/dev`, `server.env` — в `var/server/server.env`.
   Выдайте владельца `vega:vega`, права каталогов 700 и файлов 600. Для отдельного тестового хоста
   измените origin и Caddyfile, не направляя пользовательский домен на восстановленную копию.
   Если копия содержит `proxy/`, восстановите оба файла в `/etc/caddy` с владельцем `root:caddy`
   и правами 640. В старой копии без `proxy/` настройте их заново по разделу HTTPS.
   Обновите разрешённые IP для проверяющих и временно задайте `VEGA_MAIL_TRANSPORT=mailpit`,
   чтобы восстановленный тестовый экземпляр не рассылал письма пользователям.
5. Поднимите Compose с серверным overlay, затем API/worker. При обновлении версии примените
   совместимые миграции. Для точного восстановления той же версии bootstrap/init не нужны.
6. Войдите, откройте сохранённый документ, скачайте существующий ресурс и проверьте расшифровку
   настроенных ключей. Запишите дату, commit и результат проверки без секретов.

## Проверка перед приглашением пользователей

- HTTPS доверенный; с разрешённого IP после basic auth `/ready` отвечает 200.
- С запрещённого IP запросы получают 403 даже с верным паролем и поддельным `X-Forwarded-For`.
- С разрешённого IP без basic auth или с неверным паролем запросы получают 401.
- Порты зависимостей недоступны снаружи; запрет распространяется и на WebSocket.
- Приглашение и сброс пароля доставляются через Brevo и открывают правильный домен.
- Первый пользователь задаёт пароль, настраивает MFA, входит после выхода.
- Второй пользователь проходит приглашение; разрешённый проект доступен, чужой закрытый — нет.
- Создание, правка, повторное открытие документа и обмен WebSocket работают через домен.
- Импорт документа, небольшая реальная генерация и нужный экспорт дают ожидаемый результат.
  Платные проверки выполняются с согласованным небольшим бюджетом.
- После перезагрузки сервера приложение и worker запускаются, данные и ключи остаются.
- Сделана копия, проверена контрольная сумма и выполнено отдельное восстановление.

Отзывы для двух пользователей можно собирать в обычном чате: действия, ожидаемый результат,
фактический результат и correlation ID ошибки. Отдельная система обращений не требуется.

Автоматическая проверка адаптера: `pnpm test:server` (Brevo заменён тестовыми ответами).
Проверка настоящего прокси: установите Caddy и выполните `pnpm test:server-proxy`;
при нестандартном пути задайте `VEGA_CADDY_BIN`. Тест использует только loopback, временные
конфигурации и синтетический пароль; проверяет HTTP, WebSocket, IP-запрет и удаление Authorization.

Контракты интеграций: [Brevo transactional API](https://developers.brevo.com/reference/send-transac-email),
[Caddy basic_auth](https://caddyserver.com/docs/caddyfile/directives/basic_auth),
[Caddy request matchers](https://caddyserver.com/docs/caddyfile/matchers).

## Обновление

Остановите timer резервирования, сделайте копию, остановите обе службы. Запишите текущий commit,
обновите исходники, выполните frozen install, build, `test:server`, `db:migrate`, затем запустите
службы и проверьте основной сценарий. Верните timer. Не запускайте миграции автоматически при
каждом старте API. Старую версию кода можно вернуть только при совместимой схеме; восстановление
старой копии означает потерю более новых правок и выполняется отдельным осознанным действием.
