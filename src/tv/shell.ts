/**
 * The TV shell (Google TV app, or any browser with ?tv=1). Built for a remote, after the big TV apps:
 *   - a slim side menu of icons that opens with its labels when focus moves into it (Left from the first card)
 *   - a full-screen backdrop behind everything that follows whatever is focused
 *   - rows scroll so the focused card sits at a fixed spot (horizontally: first column; vertically: the row's anchor)
 *   - Right out of the menu returns to where you were; Back from a page's content goes to the menu, then out
 * Pages are ordinary Page modules (src/tv/pages/*) rendered by the same Router as the desktop app.
 */
import type { Backend, User } from '../api';
import { esc, html, raw } from '../lib/html';
import type { NavKey, ShellHooks, TabsSpec } from '../pages/types';
import type { RouterShell } from '../router';
import { initPrefs } from '../state/prefs';
import { brandMark } from '../ui/brand';
import { icon, mountIconSprite, type IconName } from '../ui/icons';
import { setBackHook } from '../ui/tv';
import './tv.css';

export interface TvShell extends RouterShell { readonly view: HTMLElement; setUser(u: User | null): void }

type TvNav = NavKey | 'search' | 'films' | 'shows';
const NAV: ReadonlyArray<{ key: TvNav; label: string; icon: IconName; href: string }> = [
  { key: 'search', label: 'Search', icon: 'search', href: '#/search' },
  { key: 'home', label: 'Home', icon: 'home', href: '#/' },
  { key: 'films', label: 'Films', icon: 'film', href: '#/films' },
  { key: 'shows', label: 'Shows', icon: 'tv', href: '#/shows' },
  { key: 'favourites', label: 'My list', icon: 'heart', href: '#/favourites' },
  { key: 'requests', label: 'Requests', icon: 'ask', href: '#/requests' },
];

export function mountTvShell(opts: { backend: Backend; navigate(path: string): void }): TvShell {
  document.documentElement.dataset.tvApp = '';
  initPrefs();
  mountIconSprite(document.body);
  document.body.insertAdjacentHTML('beforeend', html`
    <div class="tv-bg" aria-hidden="true"><img class="tv-bg-a" alt=""><img class="tv-bg-b" alt=""><i class="tv-bg-shade"></i></div>
    <nav class="tv-nav" id="tvnav" aria-label="Main">
      <span class="tv-brand">${brandMark(44)}<b>Nutty<em>fin</em></b></span>
      <ul>${NAV.map(n => html`<li><a href="${n.href}" data-tvnav="${n.key}">${icon(n.icon)}<span>${n.label}</span></a></li>`)}</ul>
      <a class="tv-me" href="#/me" data-tvnav="me"><span class="tv-ava" id="tvava"></span><span id="tvname">Me</span></a>
    </nav>
    <main class="tv-main" id="tvview"></main>
    <div class="tv-toasts" role="status" aria-live="polite" id="tvtoasts"></div>`.value);

  const nav = document.getElementById('tvnav') as HTMLElement;
  const view = document.getElementById('tvview') as HTMLElement;
  const toasts = document.getElementById('tvtoasts') as HTMLElement;
  const bgA = document.querySelector<HTMLImageElement>('.tv-bg-a') as HTMLImageElement;
  const bgB = document.querySelector<HTMLImageElement>('.tv-bg-b') as HTMLImageElement;
  let front = bgA;
  let bgUrl: string | null = null;
  let lastContent: HTMLElement | null = null;

  /* ── backdrop: cross-fade between two images so a new one never flashes in ── */
  function setBackdrop(url: string | null): void {
    if (url === bgUrl) return;
    bgUrl = url;
    const back = front === bgA ? bgB : bgA;
    if (!url) { front.classList.remove('on'); back.classList.remove('on'); return; }
    back.onload = () => { if (bgUrl !== url) return; back.classList.add('on'); front.classList.remove('on'); front = back; };
    back.src = url;
  }

  /* ── focus: remember where content focus was; keep the focused card in its place ── */
  view.addEventListener('focusin', e => {
    const el = e.target as HTMLElement;
    lastContent = el;
    const track = el.closest<HTMLElement>('[data-track]');
    if (track) {
      const card = el.closest<HTMLElement>('[data-track] > *') ?? el;
      track.scrollTo({ left: Math.max(0, card.offsetLeft - (track.firstElementChild as HTMLElement).offsetLeft), behavior: smooth() });
    }
    const row = el.closest<HTMLElement>('[data-row]');
    const scroller = el.closest<HTMLElement>('[data-vscroll]') ?? view;
    if (row) scroller.scrollTo({ top: Math.max(0, row.offsetTop - Number(scroller.dataset.anchor ?? 0)), behavior: smooth() });
    else if (!track && !el.closest('[data-grid]')) el.scrollIntoView({ block: 'nearest', behavior: smooth() });
    const bd = el.closest<HTMLElement>('[data-bd]')?.dataset.bd;
    if (bd !== undefined) setBackdrop(bd || null);
  });

  // every new page: once it is on screen, put focus on its first card (pages mark it data-first)
  let settleT = 0;
  new MutationObserver(() => {
    clearTimeout(settleT);
    settleT = window.setTimeout(() => {
      const a = document.activeElement;
      const lost = !(a instanceof HTMLElement) || a === document.body || (!nav.contains(a) && !view.contains(a)) || (view.contains(a) && a.tabIndex < 0);
      if (lost && !document.querySelector('.scrim')) firstIn(view)?.focus({ preventScroll: true });
    }, 60);
  }).observe(view, { childList: true });

  nav.addEventListener('focusin', e => {
    nav.classList.add('open');
    // coming in from the page: start on the current page's item, like every TV app
    if (!nav.contains(e.relatedTarget as Node)) {
      const here = nav.querySelector<HTMLElement>('a.on');
      if (here && e.target !== here) here.focus({ preventScroll: true });
    }
  });
  nav.addEventListener('focusout', e => { if (!nav.contains(e.relatedTarget as Node)) nav.classList.remove('open'); });
  // Right from the menu goes back to where you were in the page, not to whatever happens to sit to its right
  nav.addEventListener('keydown', e => {
    if (e.key !== 'ArrowRight') return;
    e.preventDefault();
    if (lastContent?.isConnected) lastContent.focus({ preventScroll: true }); else firstIn(view)?.focus();
  });

  // Back: content -> menu -> leave the app. Pages with their own idea of Back (closing a panel) handle Escape first.
  setBackHook(() => {
    const a = document.activeElement;
    if (a instanceof HTMLElement && view.contains(a) && !location.hash.startsWith('#/watch')) {
      const atRoot = ['#/', '', '#/home', '#/films', '#/shows', '#/favourites', '#/search', '#/me', '#/requests'].includes(location.hash.split('?')[0] ?? '');
      if (atRoot) { (nav.querySelector<HTMLElement>('a.on') ?? nav.querySelector<HTMLElement>('a'))?.focus(); return true; }
    }
    return null; // let the default (history back, or leave) happen
  });

  const hooks: ShellHooks = {
    setTabs(_spec: TabsSpec | null) { /* TV pages put their own choices on screen */ },
    selectTab() { /* none */ },
    tabsSlot: document.createElement('div'),
    setTitle(t) { document.title = `${t} · Nuttyfin`; },
    setRequestsBadge() { /* no requests item on TV yet */ },
    setAmbient(url) { setBackdrop(url); },
    setWallImages() { /* not used on TV */ },
    toast(message) {
      const t = document.createElement('p');
      t.className = 'tv-toast';
      t.textContent = message;
      toasts.append(t);
      setTimeout(() => t.remove(), 3200);
    },
    focusSearch() { opts.navigate('/search'); },
  };

  return {
    view,
    hooks,
    setNav(key) {
      const k = location.hash.startsWith('#/requests') || location.hash.startsWith('#/discover') ? 'requests' : location.hash.startsWith('#/films') ? 'films' : location.hash.startsWith('#/shows') ? 'shows' : location.hash.startsWith('#/search') ? 'search' : location.hash.startsWith('#/me') ? 'me' : key;
      nav.querySelectorAll<HTMLElement>('[data-tvnav]').forEach(a => a.classList.toggle('on', a.dataset.tvnav === k));
    },
    setChrome(mode) {
      document.documentElement.toggleAttribute('data-tv-bare', mode === 'none');
      if (mode === 'none') setBackdrop(null);
    },
    resetSlots() { lastContent = null; },
    setUser(u) {
      (document.getElementById('tvname') as HTMLElement).textContent = u?.name ?? 'Me';
      (document.getElementById('tvava') as HTMLElement).innerHTML = u ? raw(esc((u.name[0] ?? '?').toUpperCase())).value : '';
    },
  };
}

const smooth = (): ScrollBehavior => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

export function firstIn(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('[data-first]') ?? root.querySelector<HTMLElement>('a[href], button:not([disabled])');
}
