#!/usr/bin/env bash
# Fetches AIOStreams at a tag (its newest nightly unless named) into ./source
# and moves this repository's changes, the `app` branch at the commit app.txt
# names, on top of it.
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
upstream="${UPSTREAM:-https://github.com/Viren070/AIOStreams.git}"
ours="${OURS:-$(git remote get-url origin)}"
tag="${1:-$(scripts/newest-nightly.sh)}"
app="$(tr -cd 'a-f0-9' <app.txt)"
rm -rf source
git clone -q "$upstream" source
cd source
git config user.name "aiostreams-sports"
git config user.email "aiostreams-sports@users.noreply.github.com"
git fetch -q "$ours" "$app"
base="$(git merge-base "$app" "$tag")"
# As one from the version they were written on, so git can merge each with what
# AIOStreams changed since.
git checkout -q --detach "$app"
if ! git rebase -q --onto "$tag" "$base" >"$root/rebase.log" 2>&1; then
  echo "::error::The changes no longer fit AIOStreams $tag"
  git log -1 --format='While applying: %s' REBASE_HEAD
  git diff --name-only --diff-filter=U | sed 's/^/Conflict in /'
  exit 1
fi
rm -f "$root/rebase.log"
echo "Applied $(git rev-list --count "$tag"..HEAD) changes to $tag"
