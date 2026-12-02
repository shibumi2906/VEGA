#!/usr/bin/env bash
set -euo pipefail
# Run as root. Destination must be outside /opt/vega. A brief maintenance window is required.
cd /opt/vega
exec 9>/run/lock/vega-backup.lock
flock -n 9 || { echo 'Another VEGA backup is running' >&2; exit 1; }
destination="$(realpath -e "${1:?Usage: backup.sh /existing/backup-directory}")"
case "$destination/" in /opt/vega/*) echo 'Backup destination must be outside the checkout' >&2; exit 1;; esac
umask 077
archive="$destination/vega-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir "$archive"
compose=(docker compose --project-name vega-dev --env-file var/dev/services.env -f infra/compose/compose.dev.yaml -f infra/server/compose.server.yaml)
image='postgres@sha256:742f40ea20b9ff2ff31db5458d127452988a2164df9e17441e191f3b72252193'
# Check exact existing volumes before mounting; Docker must never create an empty backup source.
for volume in postgres-data object-data mail-data; do
  docker volume inspect "vega-dev_$volume" >/dev/null
done
for config in /etc/caddy/Caddyfile /etc/caddy/vega-access.caddy; do
  test -r "$config" || { echo "Missing proxy configuration: $config" >&2; exit 1; }
done
restart_units=()
for unit in vega.service vega-worker.service; do
  if systemctl is-active --quiet "$unit"; then restart_units+=("$unit"); fi
done
resume() {
  "${compose[@]}" start
  if ((${#restart_units[@]})); then systemctl start "${restart_units[@]}"; fi
}
trap resume EXIT
systemctl stop vega.service vega-worker.service
"${compose[@]}" stop
for volume in postgres-data object-data mail-data; do
  docker run --rm --network none --entrypoint tar \
    --mount "type=volume,src=vega-dev_$volume,dst=/source,readonly" \
    --mount "type=bind,src=$archive,dst=/backup" \
    "$image" -czf "/backup/$volume.tar.gz" -C /source .
done
mkdir "$archive/secrets"
for secret in services.env csrf-secret mfa-key ai-credential-key; do
  cp "var/dev/$secret" "$archive/secrets/$secret"
done
cp var/server/server.env "$archive/server.env"
mkdir "$archive/proxy"
cp /etc/caddy/Caddyfile /etc/caddy/vega-access.caddy "$archive/proxy/"
git rev-parse HEAD > "$archive/commit.txt"
(cd "$archive" && sha256sum ./*.tar.gz ./secrets/* ./proxy/* ./server.env ./commit.txt > SHA256SUMS)
touch "$archive/COMPLETE"
echo "Backup completed: $archive"
