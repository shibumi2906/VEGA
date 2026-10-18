# Совместный сценарий и редакционные процессы

Запуск в существующем окружении: `pnpm dev:up`, `pnpm db:migrate`, `pnpm dev`. Данные dev не очищать. Тесты `pnpm test:security` создают только синтетические данные vega_test.

Проект → Совместный сценарий → создать/выбрать общий документ. Непрерывный ProseMirror редактор этапа 50 пока остаётся отдельным локальным черновиком и так обозначен. Общий документ использует текстовые поля блоков, серверные типизированные команды и единые проекции outline/cards/timeline/links/page. UUID и ссылки сохраняются при перестановках. Для структурной операции дождаться облачного ACK.

«В облаке · sequence» означает durable запись рабочего документа. «Создать сохранённую редакцию» фиксирует immutable revision на точном sequence; только её hash может утверждаться. История показывает родителей, hash и автора. Старые authorship, которые не были зафиксированы до migration 0040, показаны неизвестными. Restore preview/confirm создаёт новую редакцию и epoch; прежний approved hash остаётся в истории/решениях.

IndexedDB хранит последние 24 часа работы (до 500 pending updates, 4 MB), AES-GCM и nonextractable ключ в том же origin. Это не защита от XSS и не полный offline продукт. Запись буфера коммитится до отправки; повтор использует исходный message ID. При revoke/новом epoch replay прекращается. «Экспортировать локальный буфер» сохраняет собственные правки для явного сравнения/переноса. Logout all очищает IndexedDB.

WSS требует активную session/MFA и точный Origin. Каждое сообщение и periodic poll повторно проверяют session/grants. PostgreSQL lease 5s и fencing не позволяют двум владельцам принимать одну комнату. Другая replica получает отказ ROOM_OWNER_BUSY; инфраструктура перенаправления production пока не развёрнута. State до 2 MiB, update до 64 KiB. Compaction удаляет только payload до checkpoint; ledger dedup и immutable checkpoints остаются. Истечение lease при recovery тестируется контролируемым SQL только в синтетической БД.

Обсуждение хранит original revision/node/relative positions/fallback. При потере якоря оно historical. Предложение применимо лишь к неизменившемуся range, immutable revision не редактируется. Создать задачу можно из комментария или continuity issue; owner должен иметь доступ. Завершение задачи не утверждает произведение. Настройки почты opt-in; локальная доставка явной кнопкой. Sending коммитится до SMTP; при неизвестном исходе запрещён автоматический retry. Sending после crash и reconciliation_required разбирает оператор по Mailpit/provider logs, а не отправляет повторно вслепую.

Production baseline закрепляет точную сохранённую revision, номера, дату и цвет. Вставки сцен/страниц получают A/B/AA, content marks не зависят от soft wrap/перестановки/цвета. Подробности и font profile — [совместимость](../compatibility/screenplay.md). Это deterministic Letter grid, не обещание Final Draft/PDF-A.

Поиск literal с blockType filter, mass change только после preview hash+sequence. Если появились новые правки — построить preview заново. Print report исключает hidden/private notes; duration оценивает речь 150 слов/мин. Чужие проекты не включаются в counts.


Уточнения после аудита согласованности: «История и чтение» доступна без подключения writable room — в том числе назначенному approver без works.write и для approved work. «Прочитать точную редакцию» показывает immutable содержимое перед решением. История отсортирована по времени/UUID, cursor не переносится между произведениями. Задача из thread использует work-scoped write; проект-wide write не требуется. Nested дерево старых working_documents обходится parent-first; scene-команды текущего flat-профиля отклоняют nested AST без перестановки его узлов. Для полного rich/nested редактирования всё ещё требуется интеграция с ProseMirror.

Новые миграции 0041–0042 исправляют обработку revision outbox старым worker и записывают audit в той же транзакции, сохраняя запрет app-role на прямой INSERT audit. Повтор barrier на старом sequence после стороннего изменения HEAD даёт BARRIER_HEAD_MOVED: нужно сравнить HEAD с рабочим документом, а не считать прежний checkpoint новым сохранением.
