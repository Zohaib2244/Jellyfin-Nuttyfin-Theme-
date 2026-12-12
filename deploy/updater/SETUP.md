# Nuttyfin updater: one-time setup (applied by hand)

After this, releasing is: **push to main → GitHub builds a release → Nuttyfin shows you "Update available" →
press Update.** Nothing installs itself; the button is the deploy.

```
you: git push ──► GitHub Actions: check.sh → next vX.Y.Z → nuttyfin-vX.Y.Z.tar.gz on a GitHub release
                                                   │
Nuttyfin (owner only): account menu ◄── helper reads GitHub releases + /var/lib/nuttyfin-update/state.json
   "Update now" ──► helper writes request.json ──► nuttyfin-update.path ──► nuttyfin-update.service (root, boxed)
                                                   download + sha256 → releases/<tag> → swap `current`
                                                   → check /version.json → helper swap + restart if it changed
                                                   → any failure: everything put back, state "rolled-back"
```

Files in this folder: `nuttyfin-update.service`, `nuttyfin-update.path`, `helper-update.conf` (drop-in for the
helper), `nuttyfin-update.env.example` (optional alerts). The script itself is `scripts/deploy.sh`.

## Steps (run from ~/dev/nuttyfin)

Steps 1–4 were applied on 7 December 2026 (and tested with a dummy request: the path unit fires, the boxed
service runs and rejects it). Steps 6–8 are left.

1. **State folder** (the helper writes requests, the updater writes state):
   ```bash
   sudo install -d -m 2770 -o root -g nutmag2469 /var/lib/nuttyfin-update
   ```
2. **The updater script** (repeat this step whenever `scripts/deploy.sh` changes; the app tells you when):
   ```bash
   sudo install -d -m 755 /opt/nuttyfin/updater
   sudo install -m 755 scripts/deploy.sh scripts/notify.sh /opt/nuttyfin/updater/
   ```
3. **Units:**
   ```bash
   sudo install -m 644 deploy/updater/nuttyfin-update.service deploy/updater/nuttyfin-update.path /etc/systemd/system/
   ```
4. **Let the helper reach the state folder:**
   ```bash
   sudo install -D -m 644 deploy/updater/helper-update.conf /etc/systemd/system/nuttyfin-helper.service.d/update.conf
   sudo systemctl daemon-reload
   sudo systemctl enable --now nuttyfin-update.path
   ```
5. **(Optional) phone alerts:** copy `nuttyfin-update.env.example` to `/etc/nuttyfin-update.env` (mode 600) and fill in.
**Caddy must serve `/version.json`** from the Nuttyfin folder, or every install fails its health check and rolls
back (the app also reads it to notice new releases). On avns2 the live site block lists the files it serves:
`@nuttyfin_document path / /index.html /favicon.svg /version.json` (added 12 December 2026).

6. **First release:** push main to GitHub (`git push origin main`). Wait for the green tick on the repo's
   Actions tab; the release appears under Releases as `v0.1.0`.
7. **First install, by hand** (the live helper is older than the Update button, so this one time):
   ```bash
   sudo /opt/nuttyfin/updater/deploy.sh v0.1.0
   ```
   This installs the site and the new helper (restarting it). From now on use the button.
8. **Rename the helper's settings** to the new spelling (the new helper reads both, so this can wait):
   ```bash
   sudo cp /etc/nuttyfin-helper.env ~/temp/archive/nuttyfin-helper.env.before-rename
   sudo sed -i 's/^NUTFIN_/NUTTYFIN_/' /etc/nuttyfin-helper.env
   sudo systemctl restart nuttyfin-helper
   ```

## Day to day

| You want | Do |
|---|---|
| Ship a change | commit, `git push`. ~3 min later the account menu shows "Update available"; press Update |
| A bigger version number | `scripts/release.sh minor` (or `major`) instead of a plain push |
| Push without releasing | put `[skip release]` in the commit message (docs/deploy-only pushes never release) |
| Undo the last update | `sudo /opt/nuttyfin/updater/deploy.sh --rollback` (run it again to go forward) |
| See what's live | `/opt/nuttyfin/updater/deploy.sh --status` |
| Install a specific version | `sudo /opt/nuttyfin/updater/deploy.sh v0.1.4` |
| Turn the button off | `sudo systemctl disable --now nuttyfin-update.path` (the app then says the updater isn't running) |

Logs: `journalctl -u nuttyfin-update` and `/var/lib/nuttyfin-update/{run.log,deploy.log}`.

## What it will and won't touch

- Writes only: `/opt/docker/infra/caddy/data/nuttyfin/releases/<tag>` + the `current` link, `/opt/nuttyfin/helper`
  (previous copy kept as `helper.prev`), `/var/lib/nuttyfin-update`. The unit enforces this (ProtectSystem=strict).
- Never: the Caddyfile, Docker, Jellyfin/Seerr data, `/etc/nuttyfin-helper.env`, the media drives.
- Old release folders are kept (nothing is deleted); clear them out by hand now and then.
- Only Jellyfin administrators see or can press the button; the helper re-checks that on every call and only accepts
  a tag that exists as a published GitHub release.
- Health checks: the site must serve `/version.json` with the new tag within 15 s; a changed helper must answer
  within 25 s of its restart. Otherwise everything is put back and the app shows "Failed — rolled back".
