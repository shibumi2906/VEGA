# Ключи и восстановление — этап149

**ЗАГЛУШКА escrow.** Существующие локальные MFA/package/webhook keys не являются cloud KMS или escrow.

Нужны key owner, KMS регион, ротация, retention, отдельные restore operators и порядок dual approval. Секреты не в Git/отчётах. Проверить decrypt synthetic backup через восстановленный ключ, при этом app роль не получает ключ удаления backup. Зафиксировать только key identifier/version, роли и результат, без private material. При утрате ключа backup может оказаться невосстановимым; фактическая проверка обязательна.
