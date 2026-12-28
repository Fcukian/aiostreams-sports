#!/usr/bin/env bash
# Has the next build take the `app` branch as it is on GitHub now.
set -euo pipefail
cd "$(dirname "$0")/.."
app=$(git ls-remote --exit-code origin refs/heads/app | cut -f1)
echo "$app" >app.txt
echo "Commit and push app.txt to build $app"
