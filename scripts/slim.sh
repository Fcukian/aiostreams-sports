#!/usr/bin/env bash
# Leaves out of ./source's server image what only building it needs: the web
# pages' libraries, already built into them, and files for debugging. Where
# AIOStreams has since changed those lines, its image is built as it is.
set -uo pipefail
cd "$(dirname "$0")/../source"
from='RUN pnpm install --prod --frozen-lockfile'
[ "$(grep -cFx "$from" Dockerfile)" = 1 ] || {
  echo "::warning::The Dockerfile changed, so the server image keeps all it had"
  exit 0
}
line="$from --filter \"@aiostreams/server...\" && find packages/core/dist packages/server/dist -type f \\( -name '*.map' -o -name '*.d.ts' \\) -delete"
FROM="$from" LINE="$line" perl -pi -e 's/^\Q$ENV{FROM}\E$/$ENV{LINE}/' Dockerfile
grep -F "$from" Dockerfile
