#!/usr/bin/env bash
# Run daily on the server, from the folder with your AIOStreams compose file.
# Backs up ./data, then moves to the newest build if there is one.
set -euo pipefail
service="${SERVICE:-aiostreams}"
data="${DATA:-./data}"
docker info >/dev/null 2>&1 || { echo "Docker can't be reached. Run this with sudo, or from root's crontab."; exit 1; }
[ -d "$data" ] || { echo "No $data folder to back up. Set DATA to where AIOStreams keeps its data."; exit 1; }
docker compose pull -q "$service"
image=$(docker compose config --images "$service" | head -n 1)
running=$(docker compose ps -q "$service")
if [ -n "$running" ] && [ "$(docker inspect -f '{{.Image}}' "$running")" = "$(docker image inspect -f '{{.Id}}' "$image")" ]; then
  echo "Already up to date"
  exit 0
fi
docker compose stop "$service"
mkdir -p backups
tar -czf "backups/aiostreams-$(date +%Y%m%d-%H%M).tar.gz" \
  --exclude="$data/cache" --exclude="$data/torrent/downloads" "$data" || {
    echo "The backup failed, so nothing was updated"; docker compose start "$service"; exit 1; }
find backups -name 'aiostreams-*.tar.gz' | sort -r | tail -n +8 | xargs -r rm --
docker compose up -d "$service"
