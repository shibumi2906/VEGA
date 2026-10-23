# Staging — этап148

**ЗАГЛУШКА: staging не развёрнут.** Нет endpoints, расходов и подтверждённой конфигурации. Локальный dev не объявляется облачным staging.

Нужно: выполнить согласованный IaC147 в выбранном регионе, отдельные secrets/KMS/DB/objects/mail sandbox; загрузить только synthetic dataset. Записать endpoints без credentials, deployed digests/versions, время/затраты. Проверить отсутствие public DB/objects,401 для content без сессии, cross-project deny, TLS/encryption, недоступность metadata/internal сетей для workers, allowlisted egress и mail только в test sink. Выполнить совместимый deploy/rollback, затем backup149. [Блокирующие решения](../../infra/environments/README.md).
