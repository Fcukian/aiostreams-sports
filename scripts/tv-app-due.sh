#!/usr/bin/env bash
# Says whether this run builds the TV app: once a week, and at once for changes of
# our own or a run started by hand. $1 is the `app` branch's commit.
set -uo pipefail
cd "$(dirname "$0")/.."
yes() { echo true; exit 0; }
[ "${GITHUB_EVENT_NAME:-}" = schedule ] || yes
# A change of ours whose app build failed is still owed.
last=$(cat last-tv-app.txt 2>/dev/null)
[ -z "$last" ] || [ "$last" = "$1" ] || yes
published=$(gh api "repos/$GITHUB_REPOSITORY/releases/tags/android-nightly" \
  --jq '.assets[] | select(.name == "update.json").updated_at' 2>/dev/null) || yes
at=$(date -d "$published" +%s 2>/dev/null) && [ -n "$published" ] || yes
# Half a day short of a week, as runs start late by hours.
[ $(($(date +%s) - at)) -lt $((156 * 3600)) ] || yes
echo false
