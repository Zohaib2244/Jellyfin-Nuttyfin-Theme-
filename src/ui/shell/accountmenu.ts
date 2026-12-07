/** Avatar menu: who you are, light/dark, colour theme, background, settings (Jellyfin's own pages for the deep stuff), Sign out. A small dialog under the avatar. */
import type { User } from '../../api';
import { userImageUrl } from '../../api';
import { esc, html, raw, setHtml } from '../../lib/html';
import { leave } from '../../lib/motion';
import { BACKGROUND_CHOICES, PALETTES, getBackgroundPref, getPalette, getThemePref, setBackgroundPref, setPalette, setThemePref, type PaletteId, type ThemePref, WATCHED_MODES, getWatchedMode, setWatchedMode, type WatchedMode, type WatchedScope } from '../../state/prefs';
import { BACKGROUNDS, type BackgroundId } from './pagebg';
import { icon } from '../icons';
import { mountUpdatesPage, type UpdatesPage } from '../update/page';
import { updateBadge, type UpdateWatcher } from '../update/watcher';

const WATCHED_PLACES: ReadonlyArray<readonly [WatchedScope, string, string]> = [
  ['recent', 'In Recently added', 'Home and the Newly Added tab'],
  ['explore', 'In Explore', 'Picks, moods, "Because you watched" and genres'],
];
const THEMES: ReadonlyArray<[ThemePref, string, 'auto' | 'sunsm' | 'moonsm']> = [
  ['auto', 'Auto', 'auto'], ['light', 'Light', 'sunsm'], ['dark', 'Dark', 'moonsm'],
];

/** Jellyfin's own web app lives at /web/ on the same host in production (the dev server proxies it under /jf). */
const JF_WEB = import.meta.env.DEV ? '/jf/web/' : '/web/';
const jf = (route: string): string => `${JF_WEB}#/${route}`;
/**
 * Seerr's own site (its admin settings), worked out from the address this app is served from: `nuttyfin.avns.nut` ->
 * `http://jellyseerr.avns.nut`, `nuttyfin.avns.site` -> `https://jellyseerr.avns.site` (same scheme, sibling name). null when
 * that cannot be known (localhost, a bare IP, a one-word host): the link is then left out instead of guessing.
 * (`/seerr/` on this origin only carries Seerr's API for the app, not its web pages.)
 */
export function seerrSiteUrl(loc: { protocol: string; hostname: string } = location): string | null {
  const host = loc.hostname;
  if (!host || host === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) return null;
  const labels = host.split('.');
  return labels.length >= 3 ? `${loc.protocol}//jellyseerr.${labels.slice(1).join('.')}` : null;
}

interface SettingLink { label: string; hint: string; href: (u: User) => string | null; ic: Parameters<typeof icon>[0]; admin?: boolean }
const SETTINGS: readonly SettingLink[] = [
  { label: 'Profile & password', hint: 'Picture, password', href: u => jf(`userprofile?userId=${encodeURIComponent(u.id)}`), ic: 'user' },
  { label: 'Playback', hint: 'Quality, audio language, skip intros', href: () => jf('mypreferencesplayback'), ic: 'play' },
  { label: 'Subtitles', hint: 'Language and look', href: () => jf('mypreferencessubtitles'), ic: 'cc' },
  { label: 'Quick Connect', hint: 'Sign in a TV or phone with a code', href: () => jf('quickconnect'), ic: 'tv' },
  { label: 'All Jellyfin settings', hint: 'Display, home screen, controls', href: () => jf('mypreferencesmenu'), ic: 'gear' },
  { label: 'Server dashboard', hint: 'Users, libraries, scheduled tasks', href: () => jf('dashboard'), ic: 'server', admin: true },
  { label: 'Requests settings', hint: 'Who can ask, quotas', href: () => seerrSiteUrl(), ic: 'inbox', admin: true },
];

export const initialOf = (name: string): string => (name.trim()[0] ?? '?').toUpperCase();
export const roleOf = (u: User): string => (u.isAdmin ? 'Owner' : 'Member');

/** The avatar tile contents (photo when the account has one, otherwise the first letter). */
export function picMarkup(u: User): string {
  const img = u.avatarTag ? `<img src="${esc(userImageUrl(u.id, u.avatarTag))}" alt="">` : '';
  // a squared, pixel-notched tile in a stepped pixel frame (owner 6 Dec: no circles), see .pic-f in shell.css
  return `<span class="pic-f" aria-hidden="true"><span class="pic">${esc(initialOf(u.name))}${img}</span></span>`;
}

export interface AccountMenu {
  setUser(u: User | null): void;
  close(): void;
}

/** The owner's self-update (src/ui/update): a row in the menu and an "Updates" page. */
export interface MenuUpdates { watcher: UpdateWatcher; appVersion: string; appCommit: string; onDone(): void }

export function mountAccountMenu(trigger: HTMLButtonElement, onSignOut: () => void, updates?: MenuUpdates): AccountMenu {
  let user: User | null = null;
  let menu: HTMLElement | null = null;
  let upPage: UpdatesPage | null = null;

  const close = (returnFocus = false) => {
    if (!menu) return;
    const gone = menu;
    menu = null;
    upPage?.hide();
    upPage = null;
    gone.inert = true; // plays its exit, takes no focus or clicks
    leave(gone, { maxMs: 140 });
    trigger.setAttribute('aria-expanded', 'false');
    if (returnFocus) trigger.focus();
  };

  const radios = (group: HTMLElement) => Array.from(group.querySelectorAll<HTMLElement>('[role="radio"]'));
  const sync = () => {
    if (!menu) return;
    const theme = getThemePref();
    const pal = getPalette();
    const bg = getBackgroundPref();
    const sum = menu.querySelector<HTMLElement>('[data-look-sum]');
    if (sum) sum.textContent = [THEMES.find(x => x[0] === theme)?.[1], PALETTES.find(p => p.id === pal)?.label, BACKGROUNDS.find(b => b.id === bg)?.label].filter(Boolean).join(' · ');
    for (const b of menu.querySelectorAll<HTMLElement>('[data-pal-set]')) {
      const on = b.dataset.palSet === pal;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    }
    for (const b of menu.querySelectorAll<HTMLElement>('[data-bg-set]')) {
      const on = b.dataset.bgSet === bg;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    }
    for (const b of menu.querySelectorAll<HTMLElement>('[data-watched-set]')) {
      const [scope, m] = (b.dataset.watchedSet ?? '').split(':') as [WatchedScope, WatchedMode];
      const on = getWatchedMode(scope) === m;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    }
    const ws = menu.querySelector<HTMLElement>('[data-watched-sum]');
    const word = (sc: WatchedScope): string => WATCHED_MODES.find(x => x[0] === getWatchedMode(sc))?.[1] ?? '';
    if (ws) ws.textContent = `Recently added: ${word('recent')} · Explore: ${word('explore')}`;
    for (const b of menu.querySelectorAll<HTMLElement>('[data-theme-set]')) {
      const on = b.dataset.themeSet === theme;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    }
  };

  const open = () => {
    if (!user || menu) return;
    const u = user;
    // owner only: an update that is ready (or under way) gets an accented row at the top; otherwise a quiet row after Settings
    const upOn = !!(updates && u.isAdmin && updates.watcher.enabled);
    const badge = upOn && updates ? updateBadge(updates.watcher.info) : null;
    const upRow = !upOn ? '' : badge?.on
      ? html`<button type="button" class="pm-upd" data-go="updates">${icon('dl')}<span>${badge.label}<small>${badge.label.startsWith('Updating') ? 'See progress' : "See what's new"}</small></span>${icon('next')}</button>`
      : html`<button type="button" data-go="updates">${icon('dl')}<span>Updates<small>${updates?.watcher.info ? `You're on ${updates.appVersion}` : 'Check for a new version'}</small></span>${icon('next')}</button>`;
    menu = document.createElement('div');
    menu.className = 'pop';
    menu.id = 'acct-menu';
    menu.setAttribute('role', 'dialog');
    menu.setAttribute('aria-label', 'Account');
    setHtml(menu, html`
      <section class="pm-view" data-view="main">
        <div class="pm-me">${raw(picMarkup(u))}<div><b>${u.name}</b><small>${roleOf(u)} · signed in</small></div></div>
        <nav class="pm-main" aria-label="Account">
          ${badge?.on ? upRow : ''}
          <button type="button" data-go="look">${icon('palette')}<span>Appearance<small data-look-sum></small></span>${icon('next')}</button>
          <button type="button" data-go="watched">${icon('eye')}<span>Watched films<small data-watched-sum></small></span>${icon('next')}</button>
          <button type="button" data-go="settings">${icon('gear')}<span>Settings<small>Profile, playback, subtitles${u.isAdmin ? ', server' : ''}</small></span>${icon('next')}</button>
          ${badge?.on ? '' : upRow}
        </nav>
        <button type="button" class="pm-out" data-signout>${icon('logout')}Sign out</button>
      </section>
      <section class="pm-view" data-view="look" hidden aria-label="Appearance">
        <div class="pm-sub"><button type="button" class="iconbtn" data-go="main" aria-label="Back">${icon('back')}</button><h2>Appearance</h2></div>
        <h3 class="pm-h">Light or dark</h3>
        <div class="seg3" role="radiogroup" aria-label="Theme">${THEMES.map(([k, l, i]) =>
          html`<button type="button" role="radio" aria-checked="false" data-theme-set="${k}">${icon(i)}${l}</button>`)}</div>
        <h3 class="pm-h">Colour theme</h3>
        <div class="palopts" role="radiogroup" aria-label="Colour theme">${PALETTES.map(p =>
          html`<button type="button" class="palopt" role="radio" aria-checked="false" data-pal-set="${p.id}" title="${p.label}"><span class="sw" aria-hidden="true" style="--s0:${p.swatch[0]};--s1:${p.swatch[1]};--s2:${p.swatch[2]}"><i></i><i></i></span><span class="pl">${p.label}</span></button>`)}</div>
        <h3 class="pm-h">Background</h3>
        <div class="seg2" role="radiogroup" aria-label="Page background">${BACKGROUND_CHOICES.map(id => {
          const b = BACKGROUNDS.find(x => x.id === id);
          return html`<button type="button" role="radio" aria-checked="false" data-bg-set="${id}"><span class="thumbbg" data-v="${id}" aria-hidden="true"></span><span>${b?.label ?? id}</span></button>`;
        })}</div>
      </section>
      <section class="pm-view" data-view="watched" hidden aria-label="Watched films">
        <div class="pm-sub"><button type="button" class="iconbtn" data-go="main" aria-label="Back">${icon('back')}</button><h2>Watched films</h2></div>
        <p class="pm-note">What to do with films you have already seen. Keep shows them as usual, Mark adds a "Seen" band, Remove leaves them out.</p>
        ${WATCHED_PLACES.map(([scope, label, hint]) => html`<h3 class="pm-h" id="wh-${scope}">${label}</h3><p class="pm-note sm">${hint}</p>
        <div class="seg3" role="radiogroup" aria-labelledby="wh-${scope}">${WATCHED_MODES.map(([m, l]) =>
          html`<button type="button" role="radio" aria-checked="false" data-watched-set="${scope}:${m}">${l}</button>`)}</div>`)}
      </section>
      <section class="pm-view" data-view="settings" hidden aria-label="Settings">
        <div class="pm-sub"><button type="button" class="iconbtn" data-go="main" aria-label="Back">${icon('back')}</button><h2>Settings</h2></div>
        <nav class="pm-links" aria-label="Settings">${SETTINGS.filter(l => !l.admin || u.isAdmin).flatMap(l => {
          const href = l.href(u);
          return href ? [html`<a href="${href}" target="_blank" rel="noopener">${icon(l.ic)}<span>${l.label}<small>${l.hint}</small></span>${icon('ext')}</a>`] : [];
        })}</nav>
      </section>
      ${upOn ? html`<section class="pm-view" data-view="updates" hidden aria-label="Updates">
        <div class="pm-sub"><button type="button" class="iconbtn" data-go="main" aria-label="Back">${icon('back')}</button><h2>Updates</h2></div>
        <div class="up" data-up></div>
      </section>` : ''}`);
    document.body.append(menu);
    const upRoot = menu.querySelector<HTMLElement>('[data-up]');
    if (upRoot && updates) upPage = mountUpdatesPage(upRoot, updates.watcher, updates);
    // a short screen scrolls the panel: a soft fade at the bottom edge says there is more
    const pop = menu;
    const edge = () => { const more = pop.scrollHeight - pop.clientHeight - pop.scrollTop > 4; if (more) pop.dataset.more = ''; else delete pop.dataset.more; };
    pop.addEventListener('scroll', edge, { passive: true });
    new MutationObserver(edge).observe(pop, { attributes: true, subtree: true, attributeFilter: ['hidden'] });
    requestAnimationFrame(edge);
    trigger.setAttribute('aria-expanded', 'true');
    sync();
    menu.querySelector<HTMLElement>('.pm-main [data-go]')?.focus();

    menu.addEventListener('click', e => {
      const t = e.target as Element;
      const go = t.closest<HTMLElement>('[data-go]');
      if (go && menu) {
        const to = go.dataset.go ?? 'main';
        const from = menu.querySelector<HTMLElement>('.pm-view:not([hidden])')?.dataset.view;
        for (const v of menu.querySelectorAll<HTMLElement>('.pm-view')) {
          v.hidden = v.dataset.view !== to;
          // sub-pages slide in from the right, going back slides the list in from the left (motion.css, .pm-view[data-in])
          if (!v.hidden) { delete v.dataset.in; void v.offsetWidth; v.dataset.in = to === 'main' ? 'back' : 'fwd'; }
        }
        if (to === 'updates') upPage?.show(); else upPage?.hide();
        // focus: into the panel, or back onto the row you came from
        (to === 'main' ? menu.querySelector<HTMLElement>(`[data-go="${from}"]`) : menu.querySelector<HTMLElement>(`[data-view="${to}"] [data-go="main"]`))?.focus();
        return;
      }
      const th = t.closest<HTMLElement>('[data-theme-set]');
      if (th) { setThemePref(th.dataset.themeSet as ThemePref); sync(); return; }
      const pl = t.closest<HTMLElement>('[data-pal-set]');
      if (pl) { setPalette(pl.dataset.palSet as PaletteId); sync(); return; }
      const wb = t.closest<HTMLElement>('[data-watched-set]');
      if (wb) { const [scope, m] = (wb.dataset.watchedSet ?? '').split(':') as [WatchedScope, WatchedMode]; setWatchedMode(scope, m); sync(); return; }
      const bgb = t.closest<HTMLElement>('[data-bg-set]');
      if (bgb) { setBackgroundPref(bgb.dataset.bgSet as BackgroundId); sync(); return; }
      if (t.closest('[data-signout]')) { close(); onSignOut(); }
    });
    menu.addEventListener('keydown', e => {
      const g = (e.target as Element).closest<HTMLElement>('[role="radiogroup"]');
      if (g && ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
        const r = radios(g);
        const i = r.indexOf(e.target as HTMLElement);
        if (i >= 0) {
          e.preventDefault();
          const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
          const n = r[(i + step + r.length) % r.length];
          n?.focus();
          n?.click();
        }
      }
      if (e.key === 'Tab' && menu) {
        const f = Array.from(menu.querySelectorAll<HTMLElement>('a[href], button, [tabindex="0"]')).filter(x => x.tabIndex >= 0 && x.getClientRects().length);
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    });
  };

  trigger.addEventListener('click', () => (menu ? close(true) : open()));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && menu) { e.preventDefault(); close(true); } });
  document.addEventListener('pointerdown', e => {
    if (menu && !menu.contains(e.target as Node) && !trigger.contains(e.target as Node)) close();
  });

  return {
    setUser(u) { user = u; close(); },
    close: () => close(),
  };
}
