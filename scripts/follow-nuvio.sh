#!/usr/bin/env bash
# Brings ./source's sports lists up to date with Nuvio + IPTV's. Whatever can't
# be fetched or read keeps the copy in the `app` branch, so this never stops a build.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 0
repo="${NUVIO:-https://raw.githubusercontent.com/homelessbrian/NuvioPlusIPTV/HEAD}"
from="app/src/main/java/com/nuvio/tv/livetv/sports"
latest="$(mktemp -d)"
trap 'rm -rf "$latest"' EXIT
for file in SportsCatalog SportsHighlights SportsLeagueNetworks; do
  curl -fsSL --retry 3 --max-time 60 -o "$latest/$file.kt" "$repo/$from/$file.kt" ||
    echo "::warning::Could not fetch Nuvio's $file, so its last lists stay" >&2
done
curl -fsSL --retry 3 --max-time 60 -o "$latest/league-logos.json" "$repo/app/src/main/assets/league-logos-final.json" ||
  echo "::warning::Could not fetch Nuvio's league logos, so the last ones stay" >&2
[ -s "$latest/SportsCatalog.kt" ] || exit 0
[ "${1:-}" = --hash ] && { cat "$latest"/* | sha256sum | cut -c1-12; exit 0; }
node scripts/sync-nuvio.mjs "$latest/SportsCatalog.kt" \
  source/packages/core/src/jellyfin/sports/nuvio-data.ts \
  "$latest/SportsHighlights.kt" "$latest/SportsLeagueNetworks.kt" \
  "$latest/league-logos.json" ||
  echo "::warning::Could not read Nuvio's sports lists, so the last ones stay"
exit 0
