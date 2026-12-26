#!/usr/bin/env bash
# The newest tag like 2026.12.25.2149-nightly.
set -euo pipefail
tag=$(git ls-remote --tags --refs "${UPSTREAM:-https://github.com/Viren070/AIOStreams.git}" |
  sed -n 's|.*refs/tags/\([0-9]\{4\}\.[0-9.]*-nightly\)$|\1|p' | sort -V | tail -n 1)
[ -n "$tag" ] || { echo "No nightly tag found" >&2; exit 1; }
echo "$tag"
