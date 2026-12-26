#!/usr/bin/env bash
# Starts an image and checks that it answers, Sports included.
set -euo pipefail
image="$1"
docker run -d --name smoke -p 3000:3000 \
  -e SECRET_KEY="$(openssl rand -hex 32)" -e BASE_URL=http://localhost:3000 "$image" >/dev/null
trap 'docker rm -f smoke >/dev/null' EXIT
for _ in $(seq 60); do
  if info=$(curl -fsS http://localhost:3000/jellyfin/System/Info/Public 2>/dev/null); then
    jq -e '.aiostreams.features.sports == 1' <<<"$info" >/dev/null || { echo "Sports is missing"; exit 1; }
    curl -fsS -o /dev/null http://localhost:3000/jellyfin/web/
    echo "The image works"
    exit 0
  fi
  sleep 2
done
docker logs --tail 50 smoke
echo "The image didn't start"
exit 1
