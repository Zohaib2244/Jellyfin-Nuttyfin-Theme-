#!/usr/bin/env bash
# The single "is this change good?" gate: typecheck (app + helper), tests (app + helper), production build.
# CI runs it on every push; scripts/release.sh runs it before tagging. Exit 0 = ready.
set -euo pipefail
cd "$(dirname "$0")/.."
npm run typecheck
npm test
npm run build
echo "check: all passed"
