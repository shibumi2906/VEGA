# Этап147 — IaC пока не реализован

**ЗАГЛУШКА.** Нет выбранных provider/region/budget и нет удовлетворённой зависимости146. Здесь намеренно нет terraform apply или фиктивных ресурсов.

После решений из [реестра](../environments/README.md) добавить provider-specific root modules и version lock, отдельные staging/prod state с ограниченными credentials. Plan должен включать private subnets, DB без public endpoint, private encrypted objects, separate immutable backups, secrets/KMS, TLS ingress/auth, egress allowlist и worker pools. Приложить resource addresses/количество/регион/стоимость, CI plan review, policy проверки public access и budget. Перед apply — согласовать конкретный plan и spending cap.

По существующим Dockerfile собрать образы, закрепить registry digest (не local tag), получить SBOM и фактический security scan с disposition CVE. Локальная сборка старых образов не закрывает этот этап. Staging и production не создаются автоматически.
