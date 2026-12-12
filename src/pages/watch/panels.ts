/**
 * The player's pop-up panels: the right-click menu (VLC), the episodes drawer (Netflix) and the keyboard shortcuts.
 * One at a time. They own no playback state: the host says what is true and does what was picked.
 */
import { html, raw, setHtml, type SafeHtml } from '../../lib/html';
import { ic } from './icons';
import { SPEEDS } from './keys';
import { FITS, SEEK_STEPS, type Fit } from './prefs';

export type MenuAct = 'toggle' | 'back' | 'fwd' | 'subs' | 'episodes' | 'next' | 'pip' | 'fs' | 'help';
export interface MenuState { playing: boolean; step: number; speed: number; fit: Fit; hasNext: boolean; hasEpisodes: boolean; pip: boolean; fullscreen: boolean }
export interface DrawerEpisode { id: string; season: number; number: string; name: string; runtime?: number; img?: string; percent: number; played: boolean }

export interface PanelHost {
  state(): MenuState;
  act(a: MenuAct): void;
  choose(kind: 'step' | 'speed' | 'fit', value: string): void;
  playEpisode(id: string): void;
  /** a panel opened or closed: the controls stay up while one is open */
  changed(): void;
}

type Kind = 'menu' | 'help' | 'eps';

export function shortcuts(step: number): ReadonlyArray<readonly [string, string]> {
  return [
    ['Space  K', 'Play or pause'], ['←  →  J  L', `Back or forward ${step} s`], ['Shift ← →', 'Back or forward 60 s'], ['↑  ↓  wheel', 'Volume'], ['M', 'Mute'],
    ['0 – 9', 'Jump to 0–90 %'], ['PgUp  PgDn', 'Previous or next chapter'], ['[  ]  =', 'Slower, faster, normal speed'], ['E', 'One frame forward'], ['T', 'Show the time'],
    ['C', 'Subtitles on or off'], ['V', 'Next subtitle track'], ['B', 'Next soundtrack'], ['G  H', 'Subtitles earlier or later'], ['A', 'Fit, fill or stretch'],
    ['I', 'Skip intro or credits'], ['Q', 'Episodes'], ['Shift N', 'Next episode'], ['P', 'Small window'], ['F', 'Full screen'], ['?', 'This list'],
  ];
}

export class Panels {
  private kind: Kind | null = null;
  private opener: HTMLElement | null = null;
  private readonly menu: HTMLElement;
  private readonly help: HTMLElement;
  private readonly eps: HTMLElement;
  private list: readonly DrawerEpisode[] = [];
  private current = '';
  private season = 0;

  constructor(private readonly root: HTMLElement, private readonly host: PanelHost) {
    const make = (cls: string, role: string, label: string): HTMLElement => {
      const el = document.createElement('div');
      el.className = cls; el.hidden = true;
      el.setAttribute('role', role); el.setAttribute('aria-label', label);
      if (role === 'dialog') el.setAttribute('aria-modal', 'true');
      root.append(el);
      return el;
    };
    this.menu = make('pl-menu pl-card', 'menu', 'Player menu');
    this.help = make('pl-help pl-card', 'dialog', 'Keyboard shortcuts');
    this.eps = make('pl-eps', 'dialog', 'Episodes');
    this.wire();
  }

  get isOpen(): boolean { return this.kind !== null; }

  close(refocus = true): void {
    if (!this.kind) return;
    const el = this.el(this.kind);
    this.kind = null;
    el.classList.remove('on');
    window.setTimeout(() => { if (!el.classList.contains('on')) el.hidden = true; }, 320);
    this.root.classList.remove('has-drawer');
    if (refocus && this.opener && this.root.contains(this.opener)) this.opener.focus({ preventScroll: true });
    else if (el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    this.host.changed();
  }

  private el(k: Kind): HTMLElement { return k === 'menu' ? this.menu : k === 'help' ? this.help : this.eps; }

  private show(k: Kind, opener: HTMLElement | null): HTMLElement {
    if (this.kind && this.kind !== k) this.close(false);
    this.opener = opener;
    this.kind = k;
    const el = this.el(k);
    el.hidden = false;
    void el.offsetWidth; // so the entrance transition runs from the closed state
    el.classList.add('on');
    this.host.changed();
    return el;
  }

  /* ── right-click menu ── */
  openMenu(x: number, y: number): void {
    this.paintMenu();
    const el = this.show('menu', null);
    const w = el.offsetWidth; const h = el.offsetHeight;
    el.style.left = `${Math.max(8, Math.min(x, this.root.clientWidth - w - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(y, this.root.clientHeight - h - 8))}px`;
    el.tabIndex = -1;
    el.focus({ preventScroll: true });
  }

  private paintMenu(): void {
    const s = this.host.state();
    const item = (m: MenuAct, label: string, key: string): SafeHtml => html`<button type="button" role="menuitem" tabindex="-1" data-m="${m}"><span>${label}</span><kbd>${key}</kbd></button>`;
    const group = (k: 'step' | 'speed' | 'fit', title: string, options: ReadonlyArray<readonly [string, string]>, now: string): SafeHtml =>
      html`<div class="grp" role="group" aria-label="${title}"><p>${title}</p><div>${options.map(([v, l]) => html`<button type="button" role="menuitemradio" tabindex="-1" data-k="${k}" data-v="${v}" aria-checked="${String(v === now)}">${l}</button>`)}</div></div>`;
    setHtml(this.menu, html`${item('toggle', s.playing ? 'Pause' : 'Play', 'Space')}${item('back', `Back ${s.step} seconds`, '←')}${item('fwd', `Forward ${s.step} seconds`, '→')}
      <hr>
      ${group('step', 'Arrow keys skip', SEEK_STEPS.map(n => [String(n), `${n} s`] as const), String(s.step))}
      ${group('speed', 'Speed', SPEEDS.map(n => [String(n), `${n}×`] as const), String(s.speed))}
      ${group('fit', 'Picture', FITS.map(f => [f.value, f.label] as const), s.fit)}
      <hr>
      ${item('subs', 'Audio & subtitles…', 'C')}
      ${s.hasEpisodes ? item('episodes', 'Episodes', 'Q') : ''}
      ${s.hasNext ? item('next', 'Next episode', 'Shift N') : ''}
      ${s.pip ? item('pip', 'Picture in picture', 'P') : ''}
      ${item('fs', s.fullscreen ? 'Exit full screen' : 'Full screen', 'F')}
      ${item('help', 'Keyboard shortcuts', '?')}`);
  }

  /* ── shortcuts ── */
  openHelp(): void {
    setHtml(this.help, html`<div class="hd"><h2>Keyboard shortcuts</h2><button class="pl-ibtn" type="button" data-close aria-label="Close">${ic('x')}</button></div>
      <dl>${shortcuts(this.host.state().step).map(([k, what]) => html`<div><dt><kbd>${k}</kbd></dt><dd>${what}</dd></div>`)}</dl>`);
    this.show('help', document.activeElement as HTMLElement | null).querySelector<HTMLElement>('[data-close]')?.focus({ preventScroll: true });
  }

  /* ── episodes drawer ── */
  openEpisodes(list: readonly DrawerEpisode[], currentId: string): void {
    this.list = list; this.current = currentId;
    this.season = list.find(e => e.id === currentId)?.season ?? list[0]?.season ?? 0;
    const seasons = [...new Set(list.map(e => e.season))];
    setHtml(this.eps, html`<div class="hd"><h2>Episodes</h2><button class="pl-ibtn" type="button" data-close aria-label="Close">${ic('x')}</button></div>
      ${seasons.length > 1 ? html`<div class="seasons" role="group" aria-label="Season">${seasons.map(n => html`<button type="button" data-s="${n}">${n === 0 ? 'Specials' : `Season ${n}`}</button>`)}</div>` : ''}
      <ul></ul>`);
    this.show('eps', document.activeElement as HTMLElement | null);
    this.root.classList.add('has-drawer');
    this.paintList();
    (this.eps.querySelector<HTMLElement>('ul [aria-current="true"]') ?? this.eps.querySelector<HTMLElement>('ul button'))?.focus({ preventScroll: true });
  }

  private paintList(): void {
    const ul = this.eps.querySelector('ul') as HTMLElement;
    for (const b of this.eps.querySelectorAll<HTMLElement>('[data-s]')) b.setAttribute('aria-pressed', String(Number(b.dataset.s) === this.season));
    // many seasons: the chosen one must not sit below the fold of the season box
    const box = this.eps.querySelector<HTMLElement>('.seasons');
    const on = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (box && on && on.offsetTop - box.offsetTop + on.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = on.offsetTop - box.offsetTop;
    setHtml(ul, html`${this.list.filter(e => e.season === this.season).map(e => {
      const now = e.id === this.current;
      const facts = [now ? 'Now playing' : e.played ? 'Watched' : '', e.runtime ? `${e.runtime} min` : ''].filter(Boolean).join(' · ');
      return html`<li><button type="button" data-ep="${e.id}" ${now ? raw('aria-current="true"') : ''}>
        <span class="th">${e.img ? html`<img decoding="async" src="${e.img}" alt="">` : ''}${e.percent > 0 ? html`<i style="width:${Math.min(100, e.percent).toFixed(1)}%"></i>` : ''}</span>
        <span class="tx"><b>E${e.number} · ${e.name}</b><small>${facts}</small></span></button></li>`;
    })}`);
    const cur = ul.querySelector<HTMLElement>('[aria-current="true"]')?.parentElement;
    ul.scrollTop = cur ? cur.offsetTop - ul.offsetTop - (ul.clientHeight - cur.offsetHeight) / 2 : 0;
  }

  /* ── events ── */
  private wire(): void {
    this.menu.addEventListener('click', e => {
      e.stopPropagation();
      const b = (e.target as Element).closest<HTMLElement>('button');
      if (!b) return;
      if (b.dataset.k) {
        const k = b.dataset.k as 'step' | 'speed' | 'fit';
        const v = b.dataset.v ?? '';
        this.host.choose(k, v);
        this.paintMenu(); // stays open, so several things can be changed in one go
        this.menu.querySelector<HTMLElement>(`[data-k="${k}"][data-v="${v}"]`)?.focus({ preventScroll: true });
      } else if (b.dataset.m) {
        this.close(false);
        this.host.act(b.dataset.m as MenuAct);
      }
    });
    this.help.addEventListener('click', e => { e.stopPropagation(); if ((e.target as Element).closest('[data-close]')) this.close(); });
    this.eps.addEventListener('click', e => {
      e.stopPropagation();
      const t = e.target as Element;
      if (t.closest('[data-close]')) { this.close(); return; }
      const s = t.closest<HTMLElement>('[data-s]');
      if (s) { this.season = Number(s.dataset.s); this.paintList(); return; }
      const ep = t.closest<HTMLElement>('[data-ep]')?.dataset.ep;
      if (!ep) return;
      this.close(false);
      if (ep !== this.current) this.host.playEpisode(ep);
    });
    for (const el of [this.menu, this.help, this.eps]) el.addEventListener('keydown', e => this.onKey(el, e));
    this.eps.addEventListener('wheel', e => e.stopPropagation(), { passive: true });
  }

  private onKey(el: HTMLElement, e: KeyboardEvent): void {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const k = e.key;
    if (k === 'Escape' || (el === this.help && k === '?') || (el === this.eps && k.toLowerCase() === 'q')) { e.preventDefault(); e.stopPropagation(); this.close(); return; }
    const all = Array.from(el.querySelectorAll<HTMLElement>(el === this.eps ? 'ul button' : 'button'));
    const at = all.indexOf(document.activeElement as HTMLElement);
    const by = k === 'ArrowDown' || (el === this.menu && k === 'ArrowRight') ? 1 : k === 'ArrowUp' || (el === this.menu && k === 'ArrowLeft') ? -1 : 0;
    if (by || (at >= 0 && (k === 'Home' || k === 'End'))) {
      e.preventDefault(); e.stopPropagation();
      const n = k === 'Home' ? 0 : k === 'End' ? all.length - 1 : at < 0 ? 0 : (at + by + all.length) % all.length;
      all[n]?.focus();
      return;
    }
    if (k === 'Tab') {
      if (el === this.menu) { e.preventDefault(); this.close(); return; }
      const f = Array.from(el.querySelectorAll<HTMLElement>('button'));
      const i = f.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f.at(-1)?.focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0]?.focus(); }
    }
    e.stopPropagation();
  }
}
