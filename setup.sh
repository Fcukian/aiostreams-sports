#!/usr/bin/env bash
# One-time setup: makes the GitHub repository, a signing key for the TV app, and
# starts the first build. Needs git, the GitHub CLI signed in, and Java or Docker.
set -euo pipefail
cd "$(dirname "$0")"
name="${1:-aiostreams-sports}"
for tool in git gh base64 openssl; do command -v "$tool" >/dev/null || { echo "Install $tool first"; exit 1; }; done
auth=$(gh auth status 2>&1) || { echo "Run: gh auth login"; exit 1; }
if [[ "$auth" != *workflow* ]]; then
  echo "GitHub needs to let the CLI add workflows:"
  gh auth refresh -s workflow
fi
owner=$(gh api user --jq .login)

key=release.keystore
if [ ! -f "$key" ]; then
  password=$(openssl rand -hex 24)
  args=(-genkeypair -keystore "$key" -alias aiostreams -keyalg RSA -keysize 4096 -validity 36500
    -storepass "$password" -keypass "$password" -dname "CN=$owner")
  if command -v keytool >/dev/null && keytool -help >/dev/null 2>&1; then keytool "${args[@]}"
  else
    docker=(docker)
    docker info >/dev/null 2>&1 || docker=(sudo docker)
    "${docker[@]}" run --rm -u "$(id -u):$(id -g)" -v "$PWD:/w" -w /w eclipse-temurin:21-jre keytool "${args[@]}"
  fi
  (umask 077; echo "$password" >keystore-password.txt)
fi
password=$(cat keystore-password.txt)

[ -d .git ] || git init -q -b main
git config user.name >/dev/null || git config user.name "$owner"
git config user.email >/dev/null || git config user.email "$owner@users.noreply.github.com"
# By name, so nothing else that is in this folder ends up on a public page.
git add .github .gitignore LICENSE README.md patches scripts setup.sh update-server.sh
git diff --cached --quiet || git commit -qm "Sports hub on AIOStreams nightlies"
# Without a push, so the first build finds the key in place.
git remote get-url origin >/dev/null 2>&1 || gh repo create "$name" --public --source . --remote origin
repo="$owner/$name"
base64 <"$key" | tr -d '\n' | gh secret set ANDROID_KEYSTORE_BASE64 -R "$repo"
printf %s "$password" | gh secret set ANDROID_KEYSTORE_PASSWORD -R "$repo"
printf %s "$password" | gh secret set ANDROID_KEY_PASSWORD -R "$repo"
printf %s aiostreams | gh secret set ANDROID_KEY_ALIAS -R "$repo"
git push -q -u origin main
echo
echo "Done. The first build is running: https://github.com/$repo/actions"
echo "Keep release.keystore and keystore-password.txt somewhere safe; they are not on GitHub."
