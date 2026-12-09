#!/usr/bin/env bash
# One-command sync: merge upstream/main into this fork and trigger a new build+release.
# Usage: bash scripts/sync-upstream.sh
set -euo pipefail

cd "$(dirname "$0")/.."

echo "== Fetching upstream =="
git fetch upstream main

echo "== Merging upstream/main into main =="
git checkout main
git merge --no-edit upstream/main

echo "== Pushing main (this triggers the build-release workflow) =="
git push fork main

echo "Done. Watch the release at: https://github.com/buildin1/Gemini-Bridge/actions"
