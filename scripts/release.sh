#!/usr/bin/env bash
# Cut a release: run the gate, tag main, push main + tag (GitHub or Forgejo),
# make the release page (scripts/release-page.sh) and send an alert (scripts/notify.sh).
#
#   scripts/release.sh            next patch version (v0.1.0 if there are no tags yet)
#   scripts/release.sh minor      next minor;  `major` likewise
#   scripts/release.sh v1.2.3     an explicit version
#   scripts/release.sh --deploy   release, then deploy it with the same single confirmation
#   add --yes to skip the confirmation
#
# Owner only: agents never run this. From the release-hub kit (release-kit init).
set -euo pipefail
cd "$(dirname "$0")/.."
APP_TITLE="Nuttyfin"

die() { echo "release: $*" >&2; exit 1; }

DEPLOY=0; YES=0; args=()
for a in "$@"; do
  case "$a" in
    --deploy) DEPLOY=1 ;;
    --yes) YES=1 ;;
    *) args+=("$a") ;;
  esac
done
set -- ${args[@]+"${args[@]}"}

[ "$(git branch --show-current)" = main ] || die "releases are cut from main (you are on $(git branch --show-current))"
[ -z "$(git status --porcelain)" ] || die "working tree is not clean; commit or stash first"
# A remote is optional: without one, tags stay here and the deploy checkout fetches from this clone.
if git remote get-url origin > /dev/null 2>&1; then
  has_origin=1
  git fetch --quiet --tags origin
  [ -z "$(git rev-list HEAD..origin/main 2> /dev/null)" ] || die "origin/main has commits you don't have; pull first"
else
  has_origin=0
fi

latest() { git tag --merged HEAD --sort=-v:refname | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | head -1 || true; }
last=$(latest)
if [ -n "$last" ] && [ "$(git rev-parse HEAD)" = "$(git rev-list -n1 "$last")" ]; then
  echo "release: HEAD is already $last, nothing new to tag"
  if [ "$DEPLOY" = 1 ]; then
    deploy_args=(); [ "$YES" = 1 ] && deploy_args+=(--yes)
    exec scripts/deploy.sh ${deploy_args[@]+"${deploy_args[@]}"} "$last"
  fi
  exit 0
fi

scripts/check.sh

bump=${1:-patch}
case "$bump" in
  v[0-9]*) [[ "$bump" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "version must be vX.Y.Z"; next=$bump ;;
  patch|minor|major)
    if [ -z "$last" ]; then next=v0.1.0; else
      IFS=. read -r ma mi pa <<< "${last#v}"
      case "$bump" in
        major) next="v$((ma + 1)).0.0" ;;
        minor) next="v$ma.$((mi + 1)).0" ;;
        patch) next="v$ma.$mi.$((pa + 1))" ;;
      esac
    fi ;;
  *) die "unknown version argument: $bump" ;;
esac
git rev-parse -q --verify "refs/tags/$next" > /dev/null && die "$next already exists"

echo; echo "release $next  (previous: ${last:-none})"
git log --oneline --max-count=30 "${last:+$last..}HEAD"
echo
push_note=""; [ "$has_origin" = 1 ] && push_note=" and push main + tag to origin"
if [ "$YES" != 1 ]; then
  [ -t 0 ] || die "needs a terminal to confirm"
  question="Tag $next$push_note?"
  [ "$DEPLOY" = 1 ] && question="Tag $next$push_note, then deploy $next to the live server?"
  read -r -p "$question [y/N] " answer
  [ "$answer" = y ] || [ "$answer" = Y ] || die "cancelled, nothing changed"
fi

git tag -a "$next" -m "$APP_TITLE $next"
[ "$has_origin" = 1 ] && git push origin main "$next"
echo "released $next"

# Release page with the commit list, and a push alert (both optional, never fatal).
if [ "$has_origin" = 1 ] && [ -f scripts/release-page.sh ]; then
  . scripts/release-page.sh
  release_page "$next" "$last" "$APP_TITLE"
fi
if [ "$DEPLOY" != 1 ] && [ -f scripts/notify.sh ]; then  # a deploy sends its own alert
  . scripts/notify.sh
  notify "$APP_TITLE $next released" "$(git rev-list --count "${last:+$last..}$next") commits since ${last:-the start}. Not deployed yet: scripts/deploy.sh" low package
fi
if [ "$DEPLOY" = 1 ]; then
  exec scripts/deploy.sh --yes "$next"
fi
