# Контракт изолированных печатных движков

Новые engine images автоматически не скачиваются. Оператор передаёт `ContainerPrintAdapter` два проверенных разных image references вида `repository@sha256:<64 hex>`. Образы должны существовать локально; digest, лицензия, версия и независимость проверяются в 132.2.

Builder stdin JSON: operation=print_convert, bytes=base64 PDF, profile=exact ProductionProfile, icc=base64 ICC. Ответ: bytes=base64 конечного PDF.

Validator stdin JSON: operation=print_validate и те же три входа. Ответ: artifactHash/profileHash/iccHash, validator (имя/версия), standard, valid, fullConformance. Протокол не является самостоятельным сертификатом: нужен реально проверенный движок с полным покрытием нужного ISO PDF/X.

Оба запускаются существующим DockerScanner без сети, read-only/nonroot, CPU/memory/time/output limits, с временной tmpfs. Неподдерживаемый формат и отсутствие движка закрывают печатный путь. Digital использует существующий converter; его структурная проверка не заменяет этот validator.
