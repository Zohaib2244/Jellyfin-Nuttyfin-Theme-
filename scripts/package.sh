#!/usr/bin/env bash
# Build one release bundle:  scripts/package.sh v0.2.3  ->  out/nuttyfin-v0.2.3.tar.gz + out/SHA256SUMS
#
# The bundle holds everything the server updater installs:
#   web/     the built site (served by Caddy from releases/<tag>)
#   helper/  the helper service source (Node runs the TypeScript directly; no dependencies)
#   updater/ scripts/deploy.sh + notify.sh, so the server can tell when its installed updater is out of date
#   VERSION  the tag
# CI calls this after scripts/check.sh; you can run it locally to see what a release contains.
set -euo pipefail
cd "$(dirname "$0")/.."
tag=${1:?usage: scripts/package.sh vX.Y.Z}
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "package: tag must be vX.Y.Z" >&2; exit 1; }

NUTTYFIN_VERSION=$tag NUTTYFIN_COMMIT=$(git rev-parse --short HEAD) npx vite build --logLevel warn
grep -q "\"version\":\"$tag\"" dist/version.json || { echo "package: dist/version.json does not say $tag" >&2; exit 1; }

stage=$(mktemp -d); trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/helper" "$stage/updater"
cp -R dist "$stage/web"
cp -R helper/src helper/package.json "$stage/helper/"
[ -f helper/.env.example ] && cp helper/.env.example "$stage/helper/"
cp scripts/deploy.sh scripts/notify.sh "$stage/updater/"
printf '%s\n' "$tag" > "$stage/VERSION"

rm -rf out; mkdir -p out   # generated; only this release's files
name=nuttyfin-$tag.tar.gz
tar -C "$stage" --owner=0 --group=0 --numeric-owner --sort=name -czf "out/$name" VERSION web helper updater
(cd out && sha256sum "$name" > SHA256SUMS)
echo "package: out/$name ($(du -h "out/$name" | cut -f1))"
