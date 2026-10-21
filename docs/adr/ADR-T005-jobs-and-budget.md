# ADR T005 Задания и денежный журнал

Дата: 2026-10-21. Технический профиль: local fake, USD integer micros.

AI использует существующие jobs/lease/fencing/job_attempts. Quote хранит неизменяемый model/route/prompt/price/eval snapshot, maximum units × batch chunks × bounded attempts. Клиент не задаёт цену. PostgreSQL сериализует резервы блокировкой budget account; CHECK не допускает reserved+spent выше hard limit. Весь batch резервируется до первого вызова.

Суммы на границе — десятичные строки micros, внутри — bigint; float, отрицательные числа, exponent и неизвестная currency запрещены. Это synthetic USD price, без внешних списаний. Ledger append-only, usage ID уникален в компании; settle возвращает прежний результат только при том же reservation/usage/amount. Compensation создаёт отдельную запись, не редактирует исходный расход.

Unknown external outcome сохраняет весь резерв. Его нельзя release или безусловно повторить. Reconciliation — отдельное административное решение с MFA, ledger entry и actual amount. Lease fencing защищает поздние результаты; schema failure не создаёт approved объект. Реальные provider/currency/tariffs требуют отдельного решения и проверок.
