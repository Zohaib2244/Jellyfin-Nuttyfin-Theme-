#!/usr/bin/env bash
# Install a Nuttyfin release on this server. This is the "updater": the Update button in the app makes the helper
# drop request.json in the state dir, a systemd path unit (deploy/updater/) starts this script as root, and it
# installs that release. The owner can run it by hand too:
#
#   sudo scripts/deploy.sh v0.1.5     install a release (downloaded from GitHub, sha256-checked)
#   sudo scripts/deploy.sh --rollback go back to what was live before the last install
#   scripts/deploy.sh --status        what is live, what the last run did
#   scripts/deploy.sh --request       (the systemd unit) take the tag from request.json
#
# What an install does, in order. Any failure puts everything back as it was and says so:
#   1. download nuttyfin-<tag>.tar.gz + SHA256SUMS from the GitHub release, check the hash
#   2. web: copy it to releases/<tag> (keeping the previous release's hashed assets so open tabs still load),
#      repoint the `current` symlink, then fetch /version.json through Caddy until it says <tag>
#   3. helper: only if its code changed, swap /opt/nuttyfin/helper (old copy kept as helper.prev), restart the
#      service and wait until it answers
#   4. write state.json (read by the helper for the in-app progress view) and send an ntfy alert if configured
#
# Never touches Caddy's config, Docker, Jellyfin data or /etc/nuttyfin-helper.env.
# Settings: environment, or /etc/nuttyfin-update.env (all optional; defaults are this server's layout).
set -Eeuo pipefail
umask 022

[ -r /etc/nuttyfin-update.env ] && . /etc/nuttyfin-update.env
REPO=${NUTTYFIN_REPO:-Zohaib2244/Jellyfin-Nuttyfin-Theme-}
WEB_ROOT=${NUTTYFIN_WEB_ROOT:-/opt/docker/infra/caddy/data/nuttyfin}
HELPER_DIR=${NUTTYFIN_HELPER_DIR:-/opt/nuttyfin/helper}
HELPER_SERVICE=${NUTTYFIN_HELPER_SERVICE:-nuttyfin-helper.service}
HELPER_URL=${NUTTYFIN_HELPER_URL:-http://192.168.1.24:8120/}
STATE_DIR=${NUTTYFIN_STATE_DIR:-/var/lib/nuttyfin-update}
STATE_GROUP=${NUTTYFIN_STATE_GROUP:-nutmag2469}
SITE_URL=${NUTTYFIN_SITE_URL:-http://192.168.1.24}
SITE_HOST=${NUTTYFIN_SITE_HOST:-nuttyfin.avns.nut}
MAX_BYTES=$((80 * 1024 * 1024))
DOWNLOAD_BASE=${NUTTYFIN_DOWNLOAD_BASE:-https://github.com/$REPO/releases/download}
SYSTEMCTL=${NUTTYFIN_SYSTEMCTL:-systemctl}   # tests swap these two

HERE=$(cd "$(dirname "$0")" && pwd)
if [ -f "$HERE/notify.sh" ]; then . "$HERE/notify.sh"; else notify() { :; }; fi

STATE=$STATE_DIR/state.json
LOG=$STATE_DIR/run.log
die() { echo "deploy: $*" >&2; exit 1; }
need_root() { [ "$(id -u)" = 0 ] || [ "${NUTTYFIN_TEST:-}" = 1 ] || die "run as root (sudo), or press Update in the app"; }

# ── state.json: one writer (this script); the helper only reads it ──
# set_state <state> <message>; DEPLOYED / PREVIOUS / TARGET / STARTED / RESTARTING come from the shell.
set_state() {
  STATE_V=$1 MESSAGE_V=$2 python3 - "$STATE" "$LOG" <<'PY'
import json, os, sys, datetime
path, log = sys.argv[1], sys.argv[2]
e = os.environ
def opt(k): return e.get(k) or None
lines = []
try:
    with open(log, encoding='utf-8', errors='replace') as f: lines = [l.rstrip('\n')[:300] for l in f][-30:]
except OSError: pass
now = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
s = e['STATE_V']
data = {
  'deployed': opt('DEPLOYED'), 'previous': opt('PREVIOUS'), 'previousLink': opt('PREVIOUS_LINK'),
  'state': s, 'target': opt('TARGET'), 'message': e['MESSAGE_V'],
  'startedAt': opt('STARTED'), 'finishedAt': None if s == 'running' else now,
  'log': lines, 'helperRestarting': e.get('RESTARTING') == '1',
}
tmp = path + '.tmp'
with open(tmp, 'w', encoding='utf-8') as f: json.dump(data, f, indent=1); f.write('\n')
os.chmod(tmp, 0o640)
os.replace(tmp, path)
PY
  chgrp "$STATE_GROUP" "$STATE" 2>/dev/null || true
}
read_state() { # read_state <key> -> value or empty
  python3 -c 'import json,sys
try: v=json.load(open(sys.argv[1])).get(sys.argv[2])
except Exception: v=None
print(v or "")' "$STATE" "$1" 2>/dev/null || true
}
say() { printf '%s %s\n' "$(date +%H:%M:%S)" "$*" | tee -a "$LOG"; }
progress() { say "$1"; set_state running "$1"; }

is_tag() { [[ "$1" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; }
live_link() { readlink "$WEB_ROOT/current" 2>/dev/null || true; }
point_web() { # point_web <relative target, e.g. releases/v0.1.5>
  ln -sfn "$1" "$WEB_ROOT/current.next"
  mv -Tf "$WEB_ROOT/current.next" "$WEB_ROOT/current"
}
web_says() { # web_says <tag>: does Caddy serve that version right now?
  curl -fsS -m 5 -H "Host: $SITE_HOST" "$SITE_URL/version.json?u=$RANDOM" 2>/dev/null | grep -q "\"version\":\"$1\""
}
helper_answers() { # any HTTP reply (401 included) means the process is up and serving
  local code; code=$(curl -s -m 3 -o /dev/null -w '%{http_code}' "$HELPER_URL" 2>/dev/null || true)
  [ -n "$code" ] && [ "$code" != 000 ]
}
wait_for() { # wait_for <seconds> <command...>
  local deadline=$((SECONDS + $1)); shift
  while [ "$SECONDS" -lt "$deadline" ]; do "$@" && return 0; sleep 1; done
  return 1
}
helper_code_differs() { # helper_code_differs <new helper dir>
  [ -d "$HELPER_DIR" ] || return 0
  ! diff -rq -x node_modules -x '.env' -x tsconfig.json -x vitest.config.ts "$1" "$HELPER_DIR" > /dev/null 2>&1
}

status() {
  echo "live web:  $(live_link)"
  echo "helper:    $($SYSTEMCTL is-active "$HELPER_SERVICE" 2>/dev/null || true)"
  if [ -r "$STATE" ]; then
    python3 -c 'import json,sys
s=json.load(open(sys.argv[1]))
for k in ("deployed","previous","state","target","message","startedAt","finishedAt"): print((k+":").ljust(11), s.get(k))' "$STATE"
  else echo "no updater runs yet ($STATE)"; fi
  local latest; latest=$(curl -fsS -m 8 "https://api.github.com/repos/$REPO/releases/latest" 2>/dev/null | python3 -c 'import json,sys; print(json.load(sys.stdin).get("tag_name",""))' 2>/dev/null || true)
  echo "latest:    ${latest:-(could not ask GitHub)}"
}

# ── install ──
install() {
  local tag=$1
  is_tag "$tag" || die "a vX.Y.Z tag is required (got '$tag')"
  mkdir -p "$STATE_DIR"
  exec 9> "$STATE_DIR/.lock"
  flock -n 9 || die "another update is running"
  : > "$LOG"

  DEPLOYED=$(read_state deployed); PREVIOUS=$(read_state previous); PREVIOUS_LINK=$(read_state previousLink)
  TARGET=$tag; STARTED=$(date -u +%FT%TZ); RESTARTING=0
  export DEPLOYED PREVIOUS PREVIOUS_LINK TARGET STARTED RESTARTING
  local old_link old_tag work web_dest helper_swapped=0 web_swapped=0
  old_link=$(live_link); old_tag=$DEPLOYED
  [ -n "$old_link" ] || die "$WEB_ROOT/current is missing; this script updates an existing install"

  work=$(mktemp -d "$STATE_DIR/.work-XXXXXX")
  # The state folder is setgid and new folders inherit that bit. Under the unit's RestrictSUIDSGID= any chmod that keeps
  # it is refused ("Operation not permitted"), so drop it before anything is created inside.
  chmod g-s "$work"
  # Anything unexpected from here on: put back what we changed, record it, alert.
  undo() {
    local why=$1
    trap - ERR
    say "FAILED: $why"
    if [ "$helper_swapped" = 1 ] && [ -d "$HELPER_DIR.prev" ]; then
      say "restoring the previous helper"
      rm -rf "$HELPER_DIR.failed"; mv -T "$HELPER_DIR" "$HELPER_DIR.failed" || true
      mv -T "$HELPER_DIR.prev" "$HELPER_DIR" || true
      $SYSTEMCTL restart "$HELPER_SERVICE" || true
      wait_for 20 helper_answers || say "the previous helper is not answering either: journalctl -u $HELPER_SERVICE"
    fi
    if [ "$web_swapped" = 1 ]; then say "pointing the site back at $old_link"; point_web "$old_link"; fi
    rm -rf "$work"
    RESTARTING=0
    set_state rolled-back "Couldn't install $tag ($why). Put back ${old_tag:-the previous version}; nothing else changed."
    notify "Nuttyfin update failed" "$tag: $why. Rolled back to ${old_tag:-$old_link}." high warning
    exit 3
  }
  trap 'undo "unexpected error on line $LINENO"' ERR

  progress "Downloading $tag"
  local base="$DOWNLOAD_BASE/$tag" name="nuttyfin-$tag.tar.gz"
  curl -fsSL -m 120 --max-filesize "$MAX_BYTES" -o "$work/$name" "$base/$name" || undo "download failed (is the release published yet?)"
  curl -fsSL -m 30 -o "$work/SHA256SUMS" "$base/SHA256SUMS" || undo "checksum file missing"
  (cd "$work" && grep -E "  $name\$" SHA256SUMS | sha256sum -c --status) || undo "checksum mismatch"
  say "checksum ok"

  progress "Unpacking"
  mkdir "$work/x"
  # Not tar: under the unit's RestrictSUIDSGID=, systemd answers openat2() with "not implemented", and Ubuntu's tar
  # creates every file with it (the first Update button press failed here). Python's "data" filter also refuses paths
  # and links that leave the folder, and drops setuid bits and the archive's owners.
  python3 -c 'import sys, tarfile
with tarfile.open(sys.argv[1]) as t: t.extractall(sys.argv[2], filter="data")' "$work/$name" "$work/x" || undo "could not unpack the bundle"
  [ "$(cat "$work/x/VERSION" 2>/dev/null)" = "$tag" ] || undo "bundle says it is $(cat "$work/x/VERSION" 2>/dev/null || echo nothing), not $tag"
  [ -f "$work/x/web/index.html" ] && grep -q "\"version\":\"$tag\"" "$work/x/web/version.json" || undo "bundle has no usable web build"
  [ -f "$work/x/helper/src/server.ts" ] || undo "bundle has no helper"
  chmod -R a+rX,go-w "$work/x"

  progress "Installing the site"
  web_dest="releases/$tag"
  if [ "$old_link" = "$web_dest" ]; then web_dest="releases/$tag-$(date +%Y%m%d-%H%M%S)"; fi  # reinstalling the live tag
  rm -rf "$WEB_ROOT/$web_dest.tmp"
  cp -R "$work/x/web" "$WEB_ROOT/$web_dest.tmp"
  # Tabs still open on the old release ask for its hashed files: carry them over (never overwrite new ones).
  [ -d "$WEB_ROOT/$old_link/assets" ] && cp -Rn "$WEB_ROOT/$old_link/assets/." "$WEB_ROOT/$web_dest.tmp/assets/" 2>/dev/null || true
  rm -rf "$WEB_ROOT/$web_dest"; mv -T "$WEB_ROOT/$web_dest.tmp" "$WEB_ROOT/$web_dest"
  point_web "$web_dest"; web_swapped=1
  wait_for 15 web_says "$tag" || undo "the site did not serve $tag after the switch"
  say "site is serving $tag"

  if helper_code_differs "$work/x/helper"; then
    progress "Updating the helper"
    rm -rf "$HELPER_DIR.next" "$HELPER_DIR.prev"
    cp -a "$HELPER_DIR" "$HELPER_DIR.next"   # keeps files the bundle does not carry (tsconfig, node_modules, ...)
    rm -rf "$HELPER_DIR.next/src"
    cp -R "$work/x/helper/." "$HELPER_DIR.next/"
    [ "$(id -u)" = 0 ] && chown -R root:root "$HELPER_DIR.next"; chmod -R a+rX,go-w "$HELPER_DIR.next"
    mv -T "$HELPER_DIR" "$HELPER_DIR.prev"; mv -T "$HELPER_DIR.next" "$HELPER_DIR"; helper_swapped=1
    RESTARTING=1; progress "Restarting the helper (the app may pause for a few seconds)"
    $SYSTEMCTL restart "$HELPER_SERVICE" || undo "the helper did not restart"
    sleep 2
    wait_for 25 helper_answers && $SYSTEMCTL is-active --quiet "$HELPER_SERVICE" || undo "the new helper did not come up"
    RESTARTING=0; say "helper is answering"
  else
    say "helper unchanged, not restarted"
    rm -rf "$HELPER_DIR.prev"   # an older copy would make --rollback restore the wrong helper
  fi

  trap - ERR
  local note=""
  if [ -f "$work/x/updater/deploy.sh" ] && ! cmp -s "$work/x/updater/deploy.sh" "$0"; then
    note=" The updater itself changed in this release: re-run step 2 of deploy/updater/SETUP.md when convenient."
    say "note: the updater script in this release is newer than the installed one"
  fi
  rm -rf "$work"
  PREVIOUS=${old_tag:-}; PREVIOUS_LINK=$old_link; DEPLOYED=$tag
  printf '%s %s -> %s OK\n' "$(date -u +%FT%TZ)" "${old_tag:-$old_link}" "$tag" >> "$STATE_DIR/deploy.log"
  say "done: $tag is live"
  set_state ok "$tag is live.$note"
  notify "Nuttyfin $tag is live" "Installed from the app (was ${old_tag:-$old_link}).$note" default rocket
}

rollback() {
  mkdir -p "$STATE_DIR"
  exec 9> "$STATE_DIR/.lock"
  flock -n 9 || die "another update is running"
  : > "$LOG"
  DEPLOYED=$(read_state deployed); PREVIOUS=$(read_state previous); PREVIOUS_LINK=$(read_state previousLink)
  [ -n "$PREVIOUS_LINK" ] && [ -d "$WEB_ROOT/$PREVIOUS_LINK" ] || die "no previous release recorded"
  TARGET=${PREVIOUS:-$PREVIOUS_LINK}; STARTED=$(date -u +%FT%TZ); RESTARTING=0
  export DEPLOYED PREVIOUS PREVIOUS_LINK TARGET STARTED RESTARTING
  local cur; cur=$(live_link)
  point_web "$PREVIOUS_LINK"; say "site -> $PREVIOUS_LINK"
  if [ -d "$HELPER_DIR.prev" ]; then
    rm -rf "$HELPER_DIR.failed"; mv -T "$HELPER_DIR" "$HELPER_DIR.failed"; mv -T "$HELPER_DIR.prev" "$HELPER_DIR"
    mv -T "$HELPER_DIR.failed" "$HELPER_DIR.prev"   # so a second --rollback goes forward again
    $SYSTEMCTL restart "$HELPER_SERVICE"; wait_for 25 helper_answers || say "helper is not answering: journalctl -u $HELPER_SERVICE"
    say "helper restored"
  fi
  local back=$DEPLOYED
  DEPLOYED=$PREVIOUS; PREVIOUS=$back; PREVIOUS_LINK=$cur
  set_state ok "Rolled back to ${DEPLOYED:-$(live_link)}."
  notify "Nuttyfin rolled back" "Now on ${DEPLOYED:-$(live_link)} (was ${back:-$cur})." default rewind
  echo "rolled back to ${DEPLOYED:-$(live_link)}"
}

case "${1:-}" in
  -h|--help|"") sed -n '2,12p' "$0"; exit 0 ;;
  --status) status ;;
  --rollback) need_root; rollback ;;
  --request)
    need_root
    req=$STATE_DIR/request.json
    [ -f "$req" ] || exit 0
    tag=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("tag",""))' "$req" 2>/dev/null || true)
    by=$(python3 -c 'import json,sys; print(str(json.load(open(sys.argv[1])).get("by",""))[:60])' "$req" 2>/dev/null || true)
    rm -f "$req"
    is_tag "$tag" || { echo "deploy: ignoring request with a bad tag" >&2; exit 1; }
    echo "update to $tag requested by ${by:-?}"
    install "$tag" ;;
  v*) need_root; install "$1" ;;
  *) die "unknown argument: $1 (see --help)" ;;
esac
