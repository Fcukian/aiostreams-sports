#!/usr/bin/env bash
# Writes the commits in ./source back to ./patches.
set -euo pipefail
cd "$(dirname "$0")/.."
base="$(cat source/.git/BUILT_ON)"
rm -f patches/*.patch
# Without the translation files, which each build makes again from the code.
git -C source format-patch -q -o "$PWD/patches" "$base" -- . ':!packages/web/src/locales'
echo "$base" >patches/BASE
ls patches
