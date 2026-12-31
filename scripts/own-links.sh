#!/usr/bin/env bash
# Points ./source's download buttons and the Windows app's updates at this
# repository's builds. A link AIOStreams has since changed is left as it is,
# with a warning, except the updates', which would replace this app with theirs.
set -uo pipefail
cd "$(dirname "$0")/../source"
repo="${GITHUB_REPOSITORY:?}"
ours="https://github.com/$repo/releases"
theirs="https://github.com/Viren070/AIOStreams/releases"

# swap <file> <from> <to>, all of it as it is written
swap() {
  if FROM="$2" TO="$3" perl -0pi -e 'BEGIN { $n = 0 } $n += s/\Q$ENV{FROM}\E/$ENV{TO}/g; END { $? = $n ? 0 : 1 }' "$1"; then
    return 0
  fi
  echo "::warning::Not found in $1, so it stays: $2"
  return 1
}

updates=packages/desktop/app/src/updates.rs
swap "$updates" "$theirs/download" "$ours/download" || exit 1

page=packages/frontend/src/components/menu/save-install.tsx
swap "$page" '`${DESKTOP_ASSET_URL}win-${arch ?? '"'x64'"'}.exe`' "'$ours/download/desktop-nightly/aiostreams-desktop-win-x64-nightly.exe'"
swap "$page" "$theirs/download/android/aiostreams-android-arm64-v8a.apk" "$ours/download/android-nightly/aiostreams-sports-armeabi-v7a.apk"
swap "$page" '`${DOCS_APPS_URL}/desktop#download`' "'$ours/tag/desktop-nightly'"
swap "$page" "'Windows, Mac & Linux'" "'Windows'"
swap "$page" '`${DOCS_APPS_URL}/android#download`' "'$ours/tag/android-nightly'"
swap "$page" '`${DOCS_APPS_URL}/android#on-a-tv`' "'$ours/tag/android-nightly'"
echo "Downloads and updates point at $repo"
