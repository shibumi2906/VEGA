# Развёртывание — этап147

**ЗАГЛУШКА.** Реального IaC plan, registry digests/SBOM/scan и rollout нет. См. [cloud](../../infra/cloud/README.md).

После выбранного облака: plan/cost → review → согласованный apply staging → synthetic smoke → совместимые expand/contract migrations → deploy по digest → health/ACL/egress checks → rollback до предыдущего digest. Destructive migration нельзя откатывать копированием старой схемы поверх новых данных. Production создаётся отдельным решением после staging evidence.
