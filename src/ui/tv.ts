/**
 * TV mode (Google TV app, or any browser with ?tv=1): a remote with arrows, OK and Back instead of a mouse.
 *   - html[data-tv] turns on the big-screen styles (tv.css): large focus rings, no hover-only controls.
 *   - Arrow keys move focus spatially (lib/spatial). Pages that handle arrows themselves (the player, tab strips,
 *     the A-Z rail) call preventDefault and win: this listener runs last, on window.
 *   - Back: window.nuttyfinBack() is called by the Android app. It closes the top dialog or menu (an Escape),
 *     else goes back a page; false means "nothing left, leave the app".
 * The TV app is always in TV mode. In a browser, ?tv=1 turns it on for that tab only; ?tv=0 turns it off.
 */
import { dirOf, pickNext } from '../lib/spatial';
import type { Backend } from '../api/backend';
import { html } from '../lib/html';
import { store, tabStore } from '../lib/storage';
import { openDialog } from '../pages/common/dialog';
import './tv.css';

const KEY = 'tvMode';
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), summary';

export function wantsTv(search = location.search, ua = navigator.userAgent): boolean {
  // an old build remembered ?tv=1 for good, which left PCs stuck on the TV look; forget that
  store.remove(KEY);
  const q = new URLSearchParams(search).get('tv');
  if (q === '1') tabStore.set(KEY, true);
  if (q === '0') tabStore.set(KEY, false);
  return /NuttyfinTV/.test(ua) || tabStore.get<boolean>(KEY, false);
}

const visible = (el: HTMLElement): boolean => {
  if (el.closest('[inert], [hidden], [aria-hidden="true"]')) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const s = getComputedStyle(el);
  return s.visibility !== 'hidden' && s.display !== 'none';
};

/** Where focus may go: inside the top-most dialog when one is open, else the whole page. */
function scope(): HTMLElement {
  const scrims = document.querySelectorAll<HTMLElement>('.scrim');
  const top = scrims[scrims.length - 1];
  return top ?? document.body;
}

function candidates(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(visible);
}

/** The TV shell's say on Back: true = handled, false = leave, null = do the usual. */
let backHook: (() => boolean | null) | null = null;
export function setBackHook(fn: (() => boolean | null) | null): void { backHook = fn; }

function focusEl(el: HTMLElement): void {
  el.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
  if (document.documentElement.hasAttribute('data-tv-app')) return; // the TV shell scrolls rows itself (focusin)
  el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

/** First sensible thing to focus on a fresh page: inside the view, skipping the rail. */
export function focusFirst(): void {
  const root = scope();
  const main = root === document.body ? document.querySelector<HTMLElement>('#view') ?? root : root;
  const el = main.querySelector<HTMLElement>('[data-first]') ?? candidates(main)[0] ?? candidates(root)[0];
  if (el) focusEl(el);
}

let synthetic = false;

function onKey(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
  // Esc on a keyboard (or Back on a remote that sends Escape) that nothing else used: go back a page
  if (e.key === 'Escape' && !synthetic) { const h = backHook?.(); if (h ?? pageBack()) e.preventDefault(); return; }
  const dir = dirOf(e.key);
  if (!dir) return;
  const t = e.target as HTMLElement | null;
  // typing: Left/Right move the caret; Up/Down still leave the box
  if (t?.matches?.('input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea') && (dir === 'left' || dir === 'right')) return;
  if (location.hash.startsWith('#/watch')) return; // the player owns the remote
  const root = scope();
  // the router parks focus on a hidden page heading (tabindex=-1): that is not a place to move from
  const a = document.activeElement;
  const from = a instanceof HTMLElement && a.matches(FOCUSABLE) && visible(a) && root.contains(a) ? a : null;
  e.preventDefault();
  if (!from) { focusFirst(); return; }
  const list = candidates(root).filter(c => c !== from && !c.contains(from) && !from.contains(c));
  const i = pickNext(from.getBoundingClientRect(), dir, list.map(c => c.getBoundingClientRect()));
  if (i >= 0) focusEl(list[i] as HTMLElement);
}

/** Back on the remote. true = handled here, false = let the app close. */
export function back(): boolean {
  const target = document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
  const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  synthetic = true;
  try { target.dispatchEvent(esc); } finally { synthetic = false; }
  if (esc.defaultPrevented) return true;
  if (document.fullscreenElement) { void document.exitFullscreen(); return true; }
  const hooked = backHook?.();
  if (hooked != null) return hooked;
  return pageBack();
}

function pageBack(): boolean {
  const h = location.hash;
  if (h && h !== '#/' && !/^#\/home(\/|$)/.test(h) && !h.startsWith('#/login')) {
    // opened straight onto a deep page (nothing to go back to): go home instead of leaving
    if (history.length <= 1) location.hash = '#/'; else history.back();
    return true;
  }
  return false;
}

export function initTv(): boolean {
  if (!wantsTv()) return false;
  document.documentElement.dataset.tv = '';
  // the Android app shows the desktop layout scaled to the TV (a 1080p TV is only 960 CSS pixels wide at its density)
  if (/NuttyfinTV/.test(navigator.userAgent)) document.querySelector('meta[name="viewport"]')?.setAttribute('content', 'width=1440');
  window.addEventListener('keydown', onKey);
  (window as unknown as { nuttyfinBack: () => boolean }).nuttyfinBack = back;
  // a new page: put focus somewhere useful once it has rendered
  const settle = (): void => { const a = document.activeElement; if (!(a instanceof HTMLElement) || !a.matches(FOCUSABLE)) focusFirst(); };
  window.addEventListener('hashchange', () => setTimeout(settle, 450));
  setTimeout(settle, 900);
  return true;
}

/** The bridge the Android app puts on window (absent in a browser). */
interface TvBridge { versionCode(): number; versionName(): string; installUpdate(url: string, auth: string): void }
const bridge = (): TvBridge | null => (window as unknown as { NuttyfinTV?: TvBridge }).NuttyfinTV ?? null;

/** Inside the Google TV app, once signed in: is there a newer release? Ask once per version per session. */
export async function checkTvUpdate(backend: Backend): Promise<void> {
  const app = bridge();
  if (!app || !backend.currentUser()) return;
  const r = await backend.helper.tvLatest();
  if (!r || r.versionCode <= app.versionCode() || tabStore.get<number>('tvUpdateAsked', 0) === r.versionCode) return;
  tabStore.set('tvUpdateAsked', r.versionCode);
  const notes = r.notes.split('\n').filter(l => /^\s*[-*]/.test(l)).map(l => l.replace(/^\s*[-*]\s*/, '').trim()).filter(Boolean).slice(0, 5);
  const dlg = openDialog(html`<div class="okview"><h2 tabindex="-1" data-autofocus>Nuttyfin TV ${r.tag} is out</h2>
    <p>You have ${app.versionName()}. ${notes.length ? 'What is new:' : 'Updating takes a moment; the TV will ask you to confirm.'}</p>
    ${notes.length ? html`<ul class="tv-notes">${notes.map(n => html`<li>${n}</li>`)}</ul>` : ''}
    <div class="acts"><button class="btn" type="button" data-close>Later</button><button class="btn primary" type="button" id="tv-upd">Update now</button></div></div>`, { label: 'App update' });
  dlg.body.querySelector<HTMLElement>('#tv-upd')?.focus();
  dlg.body.querySelector('#tv-upd')?.addEventListener('click', () => {
    const d = backend.helper.tvDownload();
    app.installUpdate(d.url, d.auth);
    dlg.close();
  });
}
