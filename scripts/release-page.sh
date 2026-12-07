# Sourced by release.sh: `release_page <tag> <previous tag or ""> <app name>`.
#
# Makes a release page for a tag that was just pushed, with the commit subjects
# since the previous tag as its notes, on whichever host `origin` points at:
#   GitHub   uses the gh CLI (must be logged in)
#   Forgejo  uses its API: git config avn.forgejoApi (base URL, e.g. the LAN
#            address so it skips Cloudflare) + avn.forgejoTokenFile (a token
#            with write:repository). Set both by `release-kit init`.
# Skipped, never fatal, when it can't (no host match, no login) or AVN_RELEASE_PAGE=0.
# Re-running is safe: an existing page is left alone.

_rp_git() { git config --get "$1" 2> /dev/null || true; }

_rp_notes() { # _rp_notes <tag> <prev>
  git log --no-merges --format='- %s' "${2:+$2..}$1"
  [ -n "$2" ] && printf '\nChanges since %s.\n' "$2"
  return 0
}

_rp_github() {
  local tag=$1 prev=$2 name=$3
  command -v gh > /dev/null || { echo "(no release page: gh is not installed)"; return 0; }
  gh auth status > /dev/null 2>&1 || { echo "(no release page: gh is not logged in)"; return 0; }
  gh release view "$tag" > /dev/null 2>&1 && { echo "release page for $tag already exists"; return 0; }
  if gh release create "$tag" --verify-tag --title "$name $tag" --notes "$(_rp_notes "$tag" "$prev")" > /dev/null; then
    echo "release page: $(gh release view "$tag" --json url -q .url 2> /dev/null)"
  else
    echo "(release page for $tag was not created; the tag is pushed, re-run: gh release create $tag)" >&2
  fi
}

_rp_forgejo() {
  local tag=$1 prev=$2 name=$3 origin=$4 api file token repo body url
  api=$(_rp_git avn.forgejoApi); file=$(_rp_git avn.forgejoTokenFile); file=${file/#\~/$HOME}
  [ -n "$api" ] && [ -r "$file" ] || { echo "(no release page: set git config avn.forgejoApi + avn.forgejoTokenFile)"; return 0; }
  command -v python3 > /dev/null || { echo "(no release page: python3 is missing)"; return 0; }
  token=$(tr -d '[:space:]' < "$file")
  repo=${origin%/}; repo=${repo%.git}
  repo=$(printf '%s' "$repo" | awk -F'[/:]' '{print $(NF-1) "/" $NF}')  # owner/name, https or ssh URL
  body=$(TAG="$tag" NAME="$name $tag" NOTES="$(_rp_notes "$tag" "$prev")" python3 -c '
import json, os
t = os.environ["TAG"]
print(json.dumps({"tag_name": t, "name": os.environ["NAME"], "body": os.environ["NOTES"], "prerelease": "-" in t}))')
  # Token via stdin (-K -) so it is not visible in `ps`.
  url=$(printf 'header = "Authorization: token %s"\n' "$token" \
    | curl -fsS -m 20 -K - -H 'Content-Type: application/json' -d "$body" "${api%/}/api/v1/repos/$repo/releases" 2> /dev/null \
    | python3 -c 'import json, sys; print(json.load(sys.stdin).get("html_url", ""))' 2> /dev/null) || true
  if [ -n "$url" ]; then echo "release page: $url"
  else echo "(release page for $tag was not created on Forgejo; it may already exist, or the token lacks write:repository)" >&2; fi
}

release_page() {
  local tag=$1 prev=${2:-} name=$3 origin
  [ "${AVN_RELEASE_PAGE:-1}" = 0 ] && return 0
  origin=$(git remote get-url origin 2> /dev/null) || return 0
  case "$origin" in
    *github.com[:/]*) _rp_github "$tag" "$prev" "$name" ;;
    *) [ -n "$(_rp_git avn.forgejoApi)" ] && _rp_forgejo "$tag" "$prev" "$name" "$origin" ;;
  esac
  return 0
}
