#!/usr/bin/env bash
# Fetches AIOStreams at a tag (its newest nightly unless named) into ./source
# and puts every change in ./patches on top of it.
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
upstream="${UPSTREAM:-https://github.com/Viren070/AIOStreams.git}"
tag="${1:-$(scripts/newest-nightly.sh)}"
base="$(cat patches/BASE)"
rm -rf source
git clone -q "$upstream" source
cd source
git config user.name "aiostreams-sports"
git config user.email "aiostreams-sports@users.noreply.github.com"
# First onto the version they were written for, then moved from there as one, so
# git can merge each with what AIOStreams changed since.
git checkout -q --detach "$base"
git am -q "$root"/patches/*.patch
if ! git rebase -q --onto "$tag" "$base" >"$root/rebase.log" 2>&1; then
  echo "::error::The changes no longer fit AIOStreams $tag"
  git log -1 --format='While applying: %s' REBASE_HEAD
  git diff --name-only --diff-filter=U | sed 's/^/Conflict in /'
  exit 1
fi
rm -f "$root/rebase.log"
git rev-parse "$tag^{commit}" >"$(git rev-parse --git-dir)/BUILT_ON"
echo "Applied $(git rev-list --count "$tag"..HEAD) changes to $tag"
