/**
 * "A new release went live", for everyone. Release builds only (dev builds skip all of it).
 * Asks /version.json (no cache) when the tab becomes visible, every 10 minutes, and right after the owner's own update.
 *   - web: a small polite pill at the bottom, "Nuttyfin was updated · Reload", dismissible; held while on the player
 *   - TV: no pill; reloads by itself at the next route change that does not go to the player
 * Rules: src/lib/update.ts (pillDecision, tvShouldReload).
 */
import { esc } from '../../lib/html';
import { tabStore } from '../../lib/storage';
import { isWatchHash, pillDecision, tvShouldReload } from '../../lib/update';
import { icon } from '../icons';
import './update.css';

const EVERY_MS = 10 * 60_000;
const DISMISS_KEY = 'updPillDismissed';

export interface LiveVersionOptions {
  tv: boolean;
  appVersion: string;
  isRelease: boolean;
  /** what is deployed now; null when unknown (offline, no file) */
  fetchLive?: () => Promise<string | null>;
}

let checkNowFn: () => void = () => {};
/** Ask /version.json now (the owner's update just finished). No-op until initLiveVersion ran, and on dev builds. */
export const checkLiveVersionNow = (): void => checkNowFn();

export async function fetchVersionFile(): Promise<string | null> {
  try {
    const r = await fetch(`${import.meta.env.BASE_URL ?? '/'}version.json`, { cache: 'no-store', headers: { Accept: 'application/json' } });
    if (!r.ok) return null;
    const j = (await r.json()) as { version?: unknown };
    return typeof j.version === 'string' ? j.version : null;
  } catch { return null; }
}

export function initLiveVersion(o: LiveVersionOptions): void {
  if (!o.isRelease) return;
  const fetchLive = o.fetchLive ?? fetchVersionFile;
  let live: string | null = null;
  let busy = false;
  let region: HTMLElement | null = null;

  const check = async (): Promise<void> => {
    if (busy) return;
    busy = true;
    try { const v = await fetchLive(); if (v) live = v; } finally { busy = false; }
    decide();
  };
  checkNowFn = () => void check();

  /* web: one polite live region that exists from the start, so the pill's words are announced when they arrive */
  const ensureRegion = (): HTMLElement => {
    if (region) return region;
    region = document.createElement('div');
    region.className = 'upill-wrap';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    document.body.append(region);
    region.addEventListener('click', e => {
      const b = (e.target as Element).closest<HTMLElement>('[data-upill]');
      if (!b) return;
      if (b.dataset.upill === 'reload') { location.reload(); return; }
      tabStore.set(DISMISS_KEY, live);
      hidePill();
    });
    return region;
  };
  const hidePill = (): void => {
    const p = region?.querySelector<HTMLElement>('.upill');
    if (!p) return;
    p.dataset.leaving = '';
    const back = p.contains(document.activeElement);
    setTimeout(() => p.remove(), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180);
    if (back) (document.querySelector<HTMLElement>('#view h1, #view [tabindex="-1"]') ?? document.body).focus?.();
  };
  const showPill = (): void => {
    const r = ensureRegion();
    if (r.querySelector('.upill:not([data-leaving])')) return;
    r.insertAdjacentHTML('beforeend', `<div class="upill">${icon('spark').value}<span>Nuttyfin was updated${live ? ` <small>${esc(live)}</small>` : ''}</span>`
      + `<button type="button" class="upill-go" data-upill="reload">Reload</button>`
      + `<button type="button" class="upill-x" data-upill="dismiss" aria-label="Dismiss">${icon('x').value}</button></div>`);
  };

  function decide(): void {
    if (o.tv) return; // TV acts on route changes only
    const d = pillDecision({ isRelease: o.isRelease, appVersion: o.appVersion, live, onWatch: isWatchHash(location.hash), dismissed: tabStore.get<string | null>(DISMISS_KEY, null) });
    if (d === 'show') showPill(); else hidePill(); // 'hold' on the player: out of the way, back when they leave
  }

  window.addEventListener('hashchange', () => {
    if (o.tv) {
      if (tvShouldReload({ isRelease: o.isRelease, appVersion: o.appVersion, live, nextHash: location.hash })) location.reload();
      return;
    }
    decide();
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void check(); });
  window.setInterval(() => { if (document.visibilityState === 'visible') void check(); }, EVERY_MS);
  void check();
}
