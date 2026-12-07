/**
 * The owner's update check. Only for a Jellyfin administrator, never for anyone else:
 *   - first check a few seconds after sign-in, then every 30 minutes, and when the tab comes back after 10+ minutes
 *   - a 403 is remembered: the endpoint is never asked again for that person
 * Subscribers (the avatar dot, the account menu row, the Updates page) get every new answer.
 */
import type { User } from '../../api';
import type { HelperApi, UpdateCheck, UpdateInfo, UpdateStartResult } from '../../api/desk-types';

const FIRST_MS = 3000;
const EVERY_MS = 30 * 60_000;
const STALE_MS = 10 * 60_000;

export interface UpdateWatcher {
  /** the last good answer (null: none yet, not the owner, no helper) */
  readonly info: UpdateInfo | null;
  /** ms timestamp of the last answer of any kind */
  readonly checkedAt: number;
  /** true for the owner while the helper has the update route */
  readonly enabled: boolean;
  setUser(u: User | null): void;
  /** Ask now. `quiet` = do not first probe the helper's health (the Updates page while polling). */
  check(opts?: { refresh?: boolean; quiet?: boolean }): Promise<UpdateCheck | null>;
  start(tag: string): Promise<UpdateStartResult>;
  subscribe(cb: (w: UpdateWatcher) => void): () => void;
}

export function createUpdateWatcher(helper: HelperApi, current: string | undefined): UpdateWatcher {
  let user: User | null = null;
  let info: UpdateInfo | null = null;
  let checkedAt = 0;
  let forbidden = false;
  let off = false;
  let timer = 0;
  let first = 0;
  let gen = 0;
  const subs = new Set<(w: UpdateWatcher) => void>();
  const allowed = (): boolean => !!user?.isAdmin && !forbidden && !!helper.updateStatus;
  const emit = (): void => { for (const cb of [...subs]) cb(w); };

  const check = async (opts: { refresh?: boolean; quiet?: boolean } = {}): Promise<UpdateCheck | null> => {
    if (!allowed() || !helper.updateStatus) return null;
    const my = gen;
    if (!opts.quiet && !opts.refresh && !(await helper.available())) return null; // no helper deployed: stay silent
    const r = await helper.updateStatus({ current, refresh: opts.refresh });
    if (my !== gen) return null; // signed out / someone else signed in meanwhile
    checkedAt = Date.now();
    if (r.kind === 'ok') { info = r.info; off = false; }
    else if (r.kind === 'forbidden') { forbidden = true; info = null; stop(); }
    else if (r.kind === 'off') { off = true; info = null; }
    emit();
    return r;
  };

  const stop = (): void => { clearInterval(timer); clearTimeout(first); timer = 0; first = 0; };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && allowed() && Date.now() - checkedAt > STALE_MS) void check();
  });

  const w: UpdateWatcher = {
    get info() { return info; },
    get checkedAt() { return checkedAt; },
    get enabled() { return allowed() && !off; },
    setUser(u) {
      if (u?.id === user?.id && u?.isAdmin === user?.isAdmin) return;
      gen++;
      stop();
      user = u;
      info = null;
      checkedAt = 0;
      forbidden = false;
      off = false;
      emit();
      if (!allowed()) return;
      first = window.setTimeout(() => void check(), FIRST_MS);
      timer = window.setInterval(() => void check(), EVERY_MS);
    },
    check,
    async start(tag) {
      if (!allowed() || !helper.updateStart) return { ok: false, status: 403, message: 'Only the server owner can do that' };
      return helper.updateStart(tag);
    },
    subscribe(cb) { subs.add(cb); return () => { subs.delete(cb); }; },
  };
  return w;
}

/** The menu row and the avatar dot: an update is ready, or one is under way. */
export function updateBadge(info: UpdateInfo | null): { on: boolean; label: string } | null {
  if (!info) return null;
  const busy = info.queued || info.state.state === 'running';
  if (busy) return { on: true, label: `Updating · ${info.state.target ?? info.queuedTag ?? info.latest?.tag ?? ''}`.replace(/ · $/, '') };
  if (info.available && info.latest) return { on: true, label: `Update available · ${info.latest.tag}` };
  return { on: false, label: '' };
}
