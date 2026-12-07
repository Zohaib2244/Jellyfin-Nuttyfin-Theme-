/**
 * The app shell, built ONCE at startup and never re-rendered per page:
 *   - one <aside class="rail"> (left rail on desktop, bottom tab bar on phones: the same element, restyled)
 *   - one top bar: section-tabs slot, ONE search, theme switch, avatar menu
 *   - <main><div id="view"> where pages are swapped in
 * Pages get the narrow ShellHooks API only. Login and the player set chrome "none", which hides the rail and top bar
 * with CSS (they stay in the DOM, so navigation is identical everywhere and can never jump from side to top).
 */
import type { Backend, User } from '../../api';
import { esc, html, raw, setHtml } from '../../lib/html';
import { onPrefsChange, effectiveTheme, getBackgroundPref, initPrefs, toggleTheme } from '../../state/prefs';
import type { NavKey, ShellHooks, TabsSpec } from '../../pages/types';
import type { RouterShell } from '../../router';
import { icon, mountIconSprite, pixelIcon, type IconName } from '../icons';
import { brandMark } from '../brand';
import { mountAccountMenu, picMarkup, roleOf, type AccountMenu } from './accountmenu';
import { createPageBg, type PageBg } from './pagebg';
import { mountSearch, searchMarkup, type SearchController } from './search';
import { renderTabs, type TabsController } from './tabs';
import { ARTWORK, artworkUrl } from '../../pages/login/artwork';
import { nutbot } from '../nutbot';
import { openRequestCount } from '../../state/openRequests';
import { APP_COMMIT, APP_VERSION, IS_RELEASE } from '../../lib/version';
import { createUpdateWatcher, updateBadge } from '../update/watcher';
import { checkLiveVersionNow } from '../update/live';

export interface Shell extends RouterShell {
  readonly view: HTMLElement;
  readonly pagebg: PageBg;
  setUser(u: User | null): void;
}

interface NavItem { key: NavKey; label: string; icon: IconName; href: string }
const NAV: readonly NavItem[] = [
  { key: 'home', label: 'Home', icon: 'home', href: '#/' },
  { key: 'library', label: 'Library', icon: 'film', href: '#/movies' },
  { key: 'requests', label: 'Requests', icon: 'inbox', href: '#/requests' },
  { key: 'favourites', label: 'Favourites', icon: 'heart', href: '#/favourites' },
];

export interface ShellOptions {
  backend: Backend;
  navigate(path: string): void;
}

export function mountShell({ backend, navigate }: ShellOptions): Shell {
  const body = document.body;
  initPrefs();
  mountIconSprite(body);

  const navItems = NAV.map(n =>
    html`<a class="ni" href="${n.href}" data-nav="${n.key}">${icon(n.icon)}<span class="lbl">${n.label}</span>${n.key === 'requests' ? raw('<span class="badge" id="reqBadge"></span>') : ''}</a>`);

  const shellHtml = html`
    <div class="pagebg" id="pagebg" aria-hidden="true"></div>
    <button class="skip" type="button" id="skip">Skip to content</button>
    <aside class="rail" id="rail">
      <a class="rbrand" href="#/" aria-label="Nuttyfin home">${brandMark(40)}</a>
      <nav class="nav" aria-label="Main">${navItems}</nav>
      <p class="rclock" id="rclock" aria-label="Time"></p>
    </aside>
    <header class="top" id="top">
      <a class="brand" href="#/" aria-label="Nuttyfin home">${brandMark(38)}<span class="wm">Nutty<em>fin</em></span></a>
      <div class="toptabs" id="toptabs"></div>
      ${searchMarkup()}
      <button class="iconbtn nbtop" type="button" id="nbTop" aria-label="Ask NutBot" title="Ask NutBot" hidden>${nutbot(30, 'happy')}</button>
      <button class="themesw" type="button" role="switch" id="themeSw" aria-checked="true" aria-label="Dark theme">${pixelIcon('moon', 'moon')}${pixelIcon('sun', 'sun')}</button>
      <div class="acct"><button class="avatar" type="button" id="avatarBtn" aria-haspopup="dialog" aria-expanded="false" aria-controls="acct-menu" hidden></button></div>
    </header>
    <main id="app"><div id="view"></div></main>
    <div class="toasts" id="toasts" role="status" aria-live="polite"></div>`;
  body.insertAdjacentHTML('beforeend', shellHtml.value);

  const q = <T extends HTMLElement>(sel: string) => body.querySelector<T>(sel) as T;
  const view = q('#view');
  const top = q('#top');
  const tabsSlot = q('#toptabs');
  /* On phones the section-tab strip sits UNDER the sticky top bar and scrolls away with the page (108px of fixed chrome was a
     fifth of a small screen); everywhere else it shares the bar's row with the search. One element, moved when the width changes. */
  const phone = matchMedia('(max-width: 760px)');
  const placeTabs = (): void => {
    if (phone.matches) { if (tabsSlot.parentElement === top) top.after(tabsSlot); }
    else if (tabsSlot.parentElement !== top) top.insertBefore(tabsSlot, top.children[1] ?? null);
  };
  placeTabs();
  phone.addEventListener('change', placeTabs);
  const avatarBtn = q<HTMLButtonElement>('#avatarBtn');
  const themeSw = q<HTMLButtonElement>('#themeSw');
  const toasts = q('#toasts');

  /* page background */
  const pagebg = createPageBg(q('#pagebg'), getBackgroundPref());
  // the poster wall: the same small posters as the sign-in page (already cached), in a different order each day
  const day = Math.floor(Date.now() / 86_400_000);
  pagebg.setWallImages(ARTWORK.map((id, i) => ({ id, k: (i * 7919 + day * 104_729) % 977 })).sort((a, b) => a.k - b.k).map(x => artworkUrl(x.id)));

  /* clock in the rail (desktop): day and time, quietly */
  const rclock = q('#rclock');
  const paintClock = () => {
    const d = new Date();
    const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const m = /^(.*?)\s?([ap]\.?m\.?)$/i.exec(t);
    // a little stack that fits the slim rail: the time in pixel digits, am/pm under it, then a tear-off calendar tile
    const part = (o: Intl.DateTimeFormatOptions): string => esc(d.toLocaleDateString('en-GB', o));
    rclock.innerHTML = `<b class="rc-t">${esc(m ? m[1] ?? t : t)}</b>${m ? `<span class="rc-ap">${esc((m[2] ?? '').replace(/\./g, '').toUpperCase())}</span>` : ''}`
      + `<span class="rc-cal"><i>${part({ month: 'short' })}</i><b>${part({ day: 'numeric' })}</b><small>${part({ weekday: 'short' })}</small></span>`;
    rclock.setAttribute('aria-label', d.toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' }));
  };
  paintClock();
  window.setInterval(paintClock, 20_000);

  /* NutBot, reachable from every page */
  let currentUser: User | null = null;
  const nbTop = q<HTMLButtonElement>('#nbTop'); // a button in the top bar on every size, so it never covers page content
  nbTop.addEventListener('click', () => {
    void import('../../pages/home/nutbot/launcher').then(m => m.openNutBot(backend, currentUser, nbTop));
  });

  /* theme switch */
  const paintTheme = () => {
    const dark = effectiveTheme() === 'dark';
    themeSw.setAttribute('aria-checked', String(dark));
    themeSw.setAttribute('aria-label', dark ? 'Dark theme' : 'Light theme');
    themeSw.title = dark ? 'Dark. Switch to light' : 'Light. Switch to dark';
  };
  paintTheme();
  themeSw.addEventListener('click', toggleTheme);
  onPrefsChange(() => { paintTheme(); pagebg.set(getBackgroundPref()); });

  /* toasts */
  const toast = (message: string, ic: IconName = 'check') => {
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = `${icon(ic).value}<span>${esc(message)}</span>`;
    toasts.append(t);
    const gone = (): void => { if (t.classList.contains('leaving')) return; t.classList.add('leaving'); setTimeout(() => t.remove(), 200); };
    t.addEventListener('click', gone); // a tap puts it away
    setTimeout(gone, 3500);
  };

  /* search + account */
  const search: SearchController = mountSearch(top, backend, navigate);
  // the owner's self-update: checked only for a Jellyfin administrator (watcher.ts), shown as a dot + a menu row
  const updates = createUpdateWatcher(backend.helper, IS_RELEASE ? APP_VERSION : undefined);
  const account: AccountMenu = mountAccountMenu(avatarBtn, () => { void backend.signOut(); }, {
    watcher: updates, appVersion: APP_VERSION, appCommit: APP_COMMIT, onDone: checkLiveVersionNow,
  });
  const paintUpdateDot = (): void => {
    const b = currentUser?.isAdmin ? updateBadge(updates.info) : null;
    let dot = avatarBtn.querySelector<HTMLElement>('.upd-dot');
    if (b?.on && !dot) { dot = document.createElement('span'); dot.className = 'upd-dot'; dot.setAttribute('aria-hidden', 'true'); avatarBtn.append(dot); }
    if (!b?.on) dot?.remove();
    if (currentUser) avatarBtn.setAttribute('aria-label', `${currentUser.name}, ${roleOf(currentUser)}. Account and page look${b?.on ? `. ${b.label}` : ''}`);
  };
  updates.subscribe(paintUpdateDot);

  /* rail */
  // "Skip to content": the page's own heading (or the first thing it asks focus for), scrolled into view
  q('#skip').addEventListener('click', () => {
    const target = view.querySelector<HTMLElement>('[data-autofocus], [autofocus]') ?? view.querySelector<HTMLElement>('h1') ?? view;
    if (!target.hasAttribute('tabindex') && !/^(INPUT|BUTTON|A|SELECT|TEXTAREA)$/.test(target.tagName)) target.setAttribute('tabindex', '-1');
    target.focus();
    target.scrollIntoView({ block: 'start' });
  });

  let enterTimer = 0;
  let lastChrome = '';

  /* tabs slot */
  let tabs: TabsController | null = null;
  const setTabs = (spec: TabsSpec | null) => {
    tabs?.destroy();
    tabs = null;
    if (spec) tabs = renderTabs(tabsSlot, spec); else tabsSlot.replaceChildren();
  };

  /* The Requests badge: one number (src/state/openRequests.ts) that the shell keeps fresh on every page, so it never
     depends on which page happens to set it. Pages that already hold the list may set the same number sooner. */
  const setBadge = (n: number): void => {
    const b = body.querySelector<HTMLElement>('#reqBadge');
    if (b) { b.textContent = n > 0 ? String(n) : ''; b.setAttribute('aria-label', n > 0 ? `${n} open` : ''); }
  };
  let badgeAt = 0;
  const refreshBadge = (force = false): void => {
    if (!currentUser || (!force && Date.now() - badgeAt < 30_000)) return;
    badgeAt = Date.now();
    const uid = currentUser.id;
    void openRequestCount(backend, { fresh: force }).then(n => { if (currentUser?.id === uid) setBadge(n); });
  };

  const hooks: ShellHooks = {
    setTabs,
    selectTab: id => tabs?.select(id),
    tabsSlot,
    setTitle(title) { document.title = title ? `${title} · Nuttyfin` : 'Nuttyfin'; },
    setRequestsBadge: setBadge,
    setAmbient: url => pagebg.setAmbientImage(url),
    setWallImages: urls => pagebg.setWallImages(urls),
    toast,
    focusSearch: () => search.focus(),
  };

  return {
    view,
    pagebg,
    hooks,
    setNav(key) {
      refreshBadge();
      for (const a of body.querySelectorAll<HTMLElement>('.nav .ni')) {
        if (a.dataset.nav === key) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
      }
    },
    setChrome(mode) {
      // coming from a full-screen page (sign-in, the player) or the very first paint: the rail and top bar slide in once
      if (mode === 'full' && lastChrome !== 'full') {
        body.classList.remove('shell-enter');
        void body.offsetWidth;
        body.classList.add('shell-enter');
        clearTimeout(enterTimer);
        enterTimer = window.setTimeout(() => body.classList.remove('shell-enter'), 900);
      }
      lastChrome = mode;
      body.dataset.shell = mode;
    },
    resetSlots() { setTabs(null); search.close(); account.close(); },
    setUser(u) {
      if (currentUser && (!u || u.id !== currentUser.id)) void import('../../pages/home/nutbot/launcher').then(m => m.closeNutBot());
      currentUser = u;
      badgeAt = 0;
      setBadge(0);
      if (u) refreshBadge(true);
      nbTop.hidden = !u;
      account.setUser(u);
      avatarBtn.hidden = !u;
      if (u) {
        avatarBtn.setAttribute('aria-label', `${u.name}, ${roleOf(u)}. Account and page look`);
        setHtml(avatarBtn, html`${raw(picMarkup(u))}`); // just the face; name and role live in the menu
        avatarBtn.title = u.name;
      } else avatarBtn.replaceChildren();
      updates.setUser(u);
      paintUpdateDot();
    },
  };
}
