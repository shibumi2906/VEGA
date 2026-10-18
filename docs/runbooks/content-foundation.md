# Версии, ресурсы и доставка событий
Этапы 32–40 используют текущие PostgreSQL/MinIO/SMTP и credentials; volumes не удалять. После обновления выполнить pnpm db:migrate (dev), pnpm build. Converter: docker build --pull=false --network=none -f infra/containers/converter.Dockerfile -t vega-converter:local .; uv.lock создан offline установленным pinned uv/Python образом. pnpm dev запускает HTTPS и private storage gateway.

В проекте выдать works.read/write для библиотеки, upload ограничен 16 MiB. Scanner принимает UTF-8 text, restricted PNG и ZIP только с text entries; он не заменяет полноценный антивирус для произвольных форматов. Quarantine/rejected/failed не скачиваются; при revoke активный gateway прекращает дальнейшую передачу, уже полученные байты остаются у клиента. S3 orphan при неудаче DB commit остаётся закрытым; автоматический GC будет отдельной функцией.

License event имеет точный ID/time/correlation/schema/payload, хранится отдельно от attempts/ack. Events.dispatch вызывает publish port; worker outbox.handler применяет durable PostgreSQL consumer. Retry после crash безопасен; gap не создаёт receipt. Events.metrics показывает pending/attempts/oldest. Production broker/cron/service deployment не настраивались.

Idempotency-Key допустим на content POST из contracts README. Внутренний operation ID постоянен, replay хранится минимум 7 суток; истёкший ключ не переиспользуется. UoW одного content pool/company/actor присоединяется к текущей транзакции; иной pool/context получает отдельную. Ошибка откатывает и объект, и ключ. Без ключа сохраняется прежнее поведение API.
