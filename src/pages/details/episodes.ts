/**
 * The show page's episode browser (12 Dec 2026, replaces the two-column wall of cards): season "cartridges", one big
 * screen for the selected episode with its story and actions, a numbered pixel map of the season, and a film strip.
 * One episode is described at a time, and nothing ever grows inside a grid.
 *
 * State changes (watched, progress, details arriving) are patched into the existing elements: pictures are never
 * re-created, so nothing reloads or jumps. Only picking another episode swaps the screen, with a short slide.
 */
import { imageUrl, personImageUrl } from '../../api';
import type { Episode } from '../../api/types';
import { phAttrs } from '../../lib/dom';
import { runtime } from '../../lib/format';
import { html, raw } from '../../lib/html';
import { seenTag } from '../../ui/seen';
import { ic } from '../common/icons';
import { ticksToSeconds, watchPath } from '../common/watch';
import type { DownloadWords } from './downloads';
import { isGap, type BrowserSeason, type GetAction, type GetPanel } from './missing';
import { codecName } from './playability';
import { episodeState, pickInSeason } from './target';
import { audioShort, subtitleSummary } from './views';

export interface BrowserState {
  groups: readonly BrowserSeason[];
  season: number;
  /** what Play on the banner opens (tagged "Up next" here) */
  nextUpId: string | undefined;
  /** this season's guests and file facts have arrived */
  detailed: boolean;
}

export interface BrowserOptions {
  href(path: string): string;
  owner: boolean;
  /** open on this episode (an episode link) */
  selectId?: string | undefined;
  onSeason(n: number): void;
  onToggleWatched(episodeId: string): void;
  /** missing episodes: their picture, what can be done about them, and doing it */
  still(e: Episode): string | undefined;
  panel(e: Episode): GetPanel;
  download(e: Episode): DownloadWords | undefined;
  get(action: GetAction, e: Episode): Promise<void>;
}

export interface EpisodeBrowser {
  readonly el: HTMLElement;
  /** fresh data for the same show: patched in place */
  update(state: BrowserState): void;
  readonly selectedId: string | undefined;
}

const RM = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
const seasonName = (n: number): string => (n === 0 ? 'Specials' : `Season ${n}`);
const epNo = (e: Episode): string => (e.episodeEnd ? `${e.episode}-${e.episodeEnd}` : String(e.episode));
const aired = (iso: string | undefined): string => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
};

/** "4 downloading · 1 stalled · 2 missing": what a season still lacks, by what is happening about it. */
export const lacking = (g: Pick<BrowserSeason, 'coming' | 'stuck' | 'missing'>): string =>
  [g.coming ? `${g.coming} downloading` : '', g.stuck ? `${g.stuck} stuck` : '', g.missing ? `${g.missing} missing` : ''].filter(Boolean).join(' · ');

const isUnaired = (e: Episode): boolean => !e.premiered || Date.parse(e.premiered) > Date.now();

export function createEpisodeBrowser(initial: BrowserState, o: BrowserOptions): EpisodeBrowser {
  let state = initial;
  const group = (): BrowserSeason | undefined => state.groups.find(g => g.number === state.season);
  const still = (e: Episode, width: number): string | null => (e.imageTags.primary ? imageUrl(e.id, 'Primary', { maxWidth: width, tag: e.imageTags.primary }) : o.still(e) ?? null);
  const eps = (): readonly Episode[] => group()?.eps ?? [];
  let selected: string | undefined = pickInSeason(eps(), o.selectId, state.nextUpId)?.id;
  const current = (): Episode | undefined => eps().find(e => e.id === selected) ?? eps()[0];

  let tabsBuilt = '';
  const el = document.createElement('section');
  el.className = 'section eb';
  el.id = 'episodes';
  el.setAttribute('aria-labelledby', 'h-eps');
  el.innerHTML = html`<div class="sechead"><h2 id="h-eps">Episodes</h2><p class="eb-sum"></p></div>
    <div class="eb-seasons" role="tablist" aria-label="Seasons" id="seasontabs"></div>
    <div class="eb-panel" id="seasonpanel" tabindex="-1">
      <article class="eb-stage">
        <div class="eb-screen">
          <a class="eb-view ph" href="#/"><span class="eb-pics"></span><span class="eb-pl" aria-hidden="true">${ic('play')}</span><span class="eb-prog" aria-hidden="true"><i></i></span></a>
          <button class="eb-arrow prev" type="button" data-step="-1" aria-label="Previous episode">${ic('back')}</button>
          <button class="eb-arrow next" type="button" data-step="1" aria-label="Next episode">${ic('next')}</button>
        </div>
        <div class="eb-info"><div class="eb-in">
          <div class="eb-words" aria-live="polite">
            <p class="eb-k"></p>
            <h3></h3>
            <p class="eb-meta"></p>
          </div>
          <div class="eb-acts"><a class="btn primary" data-play href="#/">${ic('play')}<span>Play</span></a>
            <button class="btn" type="button" data-epwatch="" aria-pressed="false">${ic('checkc')}<span>Mark watched</span></button>
            <span class="eb-get"></span></div>
          <p class="eb-note" role="status"></p>
          <p class="eb-ov"></p>
          <div class="eb-more"></div>
        </div></div>
      </article>
      <div class="eb-map" role="group" aria-label="Jump to an episode"></div>
      <ul class="eb-reel" aria-label="Episodes in this season"></ul>
    </div>`.value;

  const q = <T extends HTMLElement = HTMLElement>(sel: string): T => el.querySelector<T>(sel) as T;
  const map = q('.eb-map');
  const reel = q('.eb-reel');
  const pics = q('.eb-pics');
  const panel = q('#seasonpanel');
  let built = '';
  let shownStill = '';
  let moreKey = '';

  /** Season tabs: built when the set of seasons changes (a whole missing season can appear a moment later). */
  function buildTabs(): void {
    const key = state.groups.map(g => g.number).join();
    if (key === tabsBuilt) return;
    tabsBuilt = key;
    const tabs = q('#seasontabs');
    const multi = state.groups.length > 1;
    tabs.hidden = !multi;
    if (multi) panel.setAttribute('role', 'tabpanel'); else panel.removeAttribute('role');
    tabs.innerHTML = multi ? html`${state.groups.map(g => html`<button type="button" role="tab" id="stab-${g.number}" data-season="${g.number}" aria-controls="seasonpanel">
      <b>${seasonName(g.number)}</b><span class="eb-sbar" aria-hidden="true"><i></i></span><small></small></button>`)}`.value : '';
  }

  /* ── the season's map and strip: built once per season, then only patched ── */
  function buildSeason(): void {
    const list = eps();
    built = `${state.season}:${list.map(e => e.id).join()}`;
    map.innerHTML = html`${list.map(e => html`<button type="button" class="eb-px" data-pick="${e.id}" tabindex="-1">${epNo(e)}</button>`)}`.value;
    reel.innerHTML = html`${list.map(e => {
      const src = still(e, 400);
      return html`<li class="eb-it" data-ep="${e.id}">
        <button type="button" class="eb-thumb" data-pick="${e.id}" tabindex="-1">
          <span class="th ph" ${raw(phAttrs(`ep${e.id}`, `E${epNo(e)}`))}>${src ? html`<img loading="lazy" decoding="async" src="${src}" alt="">` : ''}<span class="eb-tag"></span><span class="eb-prog"><i></i></span></span>
          <span class="eb-nm"><b>E${epNo(e)}</b> ${e.name}</span></button>
        ${e.missing ? '' : html`<a class="eb-go" tabindex="-1" aria-label="Play episode ${epNo(e)}, ${e.name}">${ic('play')}</a>`}</li>`;
    })}`.value;
  }

  const playHref = (e: Episode): string => o.href(watchPath(e.id, { seconds: e.progress ? ticksToSeconds(e.progress.positionTicks) : undefined }));

  /** Everything that depends on watched / progress / next-up, without touching a picture. */
  function paintState(): void {
    const list = eps();
    const g = group();
    const have = list.filter(e => !e.missing).length;
    const seen = g?.watched ?? 0;
    const where = state.season === 0 ? '' : ` in season ${state.season}`;
    q('.eb-sum').textContent = !g ? '' : !have ? (g.absent ? 'This season is not in the library' : '') : [
      seen === have ? (lacking(g) ? `All ${have} here watched${where}` : `All of ${state.season === 0 ? 'the specials' : `season ${state.season}`} watched`) : `${seen} of ${have} watched${where}`,
      lacking(g),
    ].filter(Boolean).join(' · ');

    for (const b of el.querySelectorAll<HTMLElement>('#seasontabs [role="tab"]')) {
      const sg = state.groups.find(x => x.number === Number(b.dataset.season));
      if (!sg) continue;
      const on = sg.number === state.season;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      const total = sg.eps.filter(e => !e.missing).length;
      const all = total > 0 && sg.watched >= total;
      b.dataset.done = all ? 'all' : sg.watched > 0 ? 'some' : 'none';
      b.classList.toggle('absent', sg.absent);
      (b.querySelector('.eb-sbar i') as HTMLElement).style.transform = `scaleX(${total ? sg.watched / total : 0})`;
      const count = all ? `All ${total} watched` : sg.watched ? `${sg.watched} of ${total} watched` : `${total} ${total === 1 ? 'episode' : 'episodes'}`;
      (b.querySelector('small') as HTMLElement).textContent = sg.absent
        ? (lacking(sg) && (sg.coming || sg.stuck) ? lacking(sg) : sg.requested === 'downloading' ? 'Downloading' : sg.requested && sg.requested !== 'declined' ? 'Requested' : 'Not in library')
        : lacking(sg) ? `${count} · ${lacking(sg)}` : count;
    }

    for (const e of list) {
      const dl = e.missing ? o.download(e) : undefined;
      const st = e.missing ? (dl ? dl.kind : isUnaired(e) ? 'soon' : 'gone') : episodeState(e);
      const next = e.id === state.nextUpId;
      const sel = e.id === selected;
      const label = `Episode ${epNo(e)}, ${e.name}${st === 'watched' ? ', watched' : st === 'part' ? ', part watched' : dl ? `, ${dl.line}` : st === 'gone' ? ', missing' : st === 'soon' ? ', not aired yet' : ''}${next ? ', up next' : ''}`;
      const cell = map.querySelector<HTMLElement>(`[data-pick="${CSS.escape(e.id)}"]`);
      if (cell) {
        cell.dataset.state = st;
        cell.classList.toggle('next', next);
        cell.tabIndex = sel ? 0 : -1;
        cell.setAttribute('aria-label', label);
        cell.title = `E${epNo(e)} · ${e.name}`;
        if (sel) cell.setAttribute('aria-current', 'true'); else cell.removeAttribute('aria-current');
      }
      const item = reel.querySelector<HTMLElement>(`[data-ep="${CSS.escape(e.id)}"]`);
      if (!item) continue;
      item.classList.toggle('sel', sel);
      const thumb = item.querySelector('.eb-thumb') as HTMLElement;
      thumb.tabIndex = sel ? 0 : -1;
      thumb.setAttribute('aria-label', label);
      if (sel) thumb.setAttribute('aria-current', 'true'); else thumb.removeAttribute('aria-current');
      item.querySelector('.th')?.classList.toggle('is-seen', st === 'watched');
      const tag = item.querySelector('.eb-tag') as HTMLElement;
      item.dataset.state = st;
      const want = dl ? `${st}:${dl.tag}` : st === 'watched' ? 'seen' : next ? 'next' : st === 'gone' || st === 'soon' ? st : '';
      if (tag.dataset.k !== want) {
        tag.dataset.k = want;
        tag.innerHTML = dl ? html`<span class="eb-up ${dl.kind}">${dl.tag}</span>`.value : want === 'seen' ? seenTag().value : want === 'next' ? '<span class="eb-up">Up next</span>' : want === 'gone' ? '<span class="eb-up gone">Missing</span>' : want === 'soon' ? '<span class="eb-up soon">Coming</span>' : '';
      }
      const prog = item.querySelector('.eb-prog') as HTMLElement;
      prog.hidden = !e.progress && dl?.percent === undefined;
      (prog.firstElementChild as HTMLElement).style.width = `${e.progress?.percent ?? dl?.percent ?? 0}%`;
      item.querySelector('.eb-go')?.setAttribute('href', playHref(e));
    }
    paintStageState();
  }

  function paintStageState(): void {
    const e = current();
    if (!e) return;
    const st = episodeState(e);
    const list = eps();
    const i = list.findIndex(x => x.id === e.id);
    const dl = e.missing ? o.download(e) : undefined;
    q('.eb-k').innerHTML = html`<span>${seasonName(e.season)}</span><b>Episode ${epNo(e)}</b><span>of ${list.at(-1)?.episodeEnd ?? list.at(-1)?.episode ?? list.length}</span>${e.id === state.nextUpId ? html`<em>Up next</em>` : ''}`.value;
    const bits = [
      e.runtimeMin ? html`<span>${runtime(e.runtimeMin)}</span>` : '',
      e.progress ? html`<span class="left">${runtime(e.progress.remainingMin)} left</span>` : st === 'watched' ? html`<span class="seen">${ic('check')}Watched</span>` : '',
      dl ? html`<span class="${dl.kind}">${dl.line}</span>` : e.missing ? html`<span class="gone">${isUnaired(e) ? (aired(e.premiered) ? `Airs ${aired(e.premiered)}` : 'Air date not known') : 'Not in the library'}</span>` : '',
      aired(e.premiered) && !(e.missing && isUnaired(e)) ? html`<span>${aired(e.premiered)}</span>` : '',
    ].filter(x => x !== '');
    q('.eb-meta').innerHTML = html`${bits}`.value;
    const view = q<HTMLAnchorElement>('.eb-view');
    const play = q<HTMLAnchorElement>('[data-play]');
    if (e.missing) {
      view.removeAttribute('href'); play.hidden = true;
    } else {
      view.href = playHref(e); play.hidden = false; play.href = playHref(e);
    }
    view.setAttribute('aria-label', e.missing ? `${e.name}, not in the library yet` : `${e.progress ? 'Resume' : 'Play'} episode ${epNo(e)}, ${e.name}`);
    (play.querySelector('span') as HTMLElement).textContent = e.progress ? 'Resume' : st === 'watched' ? 'Watch again' : 'Play';
    const bar = q('.eb-view .eb-prog');
    bar.hidden = !e.progress && dl?.percent === undefined;
    (bar.firstElementChild as HTMLElement).style.width = `${e.progress?.percent ?? dl?.percent ?? 0}%`;
    q('.eb-stage').classList.toggle('gone', !!e.missing);
    paintGet(e);
    const w = q('[data-epwatch]');
    w.hidden = isGap(e);
    w.dataset.epwatch = e.id;
    w.setAttribute('aria-pressed', String(e.played));
    (w.querySelector('span') as HTMLElement).textContent = e.played ? 'Watched' : 'Mark watched';
    q<HTMLButtonElement>('.eb-arrow.prev').disabled = i <= 0;
    q<HTMLButtonElement>('.eb-arrow.next').disabled = i >= list.length - 1;
    paintMore(e);
  }

  /** A missing episode's buttons (request the season, download it, tell the owner) and what came of them. */
  function paintGet(e: Episode): void {
    const p: GetPanel = e.missing ? o.panel(e) : { buttons: [], note: '' };
    const host = q('.eb-get');
    const markup = html`${p.buttons.map((b, i) => html`<button class="btn ${i || b.quiet ? '' : 'primary'}" type="button" data-get="${b.action}" ${b.done ? raw('disabled') : ''}>${ic(b.done ? 'check' : b.action === 'tell' ? 'info' : b.action === 'season' ? 'ask' : 'dl')}<span>${b.label}</span></button>`)}`.value;
    if (host.dataset.m !== markup) { host.dataset.m = markup; host.innerHTML = markup; }
    q('.eb-note').textContent = p.note;
  }

  /** Guest stars and the file's facts (they arrive a moment after the list). */
  function paintMore(e: Episode): void {
    const guests = (e.people ?? []).filter(p => p.type === 'GuestStar');
    const v = e.versions?.[0];
    const a = v?.audio.find(x => x.isDefault) ?? v?.audio[0];
    const tech = v ? [v.videoCodec ? codecName(v.videoCodec) : '', a ? audioShort(a) : '', v.subtitles.length ? subtitleSummary(v.subtitles) : '', o.owner && v.sizeBytes ? `${(v.sizeBytes / 1e9).toFixed(1)} GB` : ''].filter(Boolean).join(' · ') : '';
    const key = `${e.id}|${guests.map(p => p.id).join()}|${tech}|${state.detailed}`;
    if (key === moreKey) return;
    moreKey = key;
    q('.eb-more').innerHTML = html`${guests.length ? html`<p class="eb-h">Guest stars</p><ul class="eb-gs">${guests.slice(0, 8).map(p => html`<li><span class="face ph" ${raw(phAttrs(p.name))}>${p.imageTag ? html`<img loading="lazy" src="${personImageUrl(p.id, p.imageTag, 80)}" alt="">` : ''}</span><span><b>${p.name}</b>${p.role ? html`<small>${p.role}</small>` : ''}</span></li>`)}</ul>` : ''}
      ${tech ? html`<p class="eb-tech">${tech}</p>` : ''}`.value;
  }

  /** The picture and words for the selected episode. `dir` 1 = moving forward, -1 = back, 0 = no movement. */
  function paintStage(dir: -1 | 0 | 1): void {
    const e = current();
    if (!e) return;
    q('.eb-words h3').textContent = e.name;
    const ov = q('.eb-ov');
    ov.textContent = e.overview ?? 'No description for this one yet.';
    q('.eb-in').scrollTop = 0;
    const src = still(e, 1280) ?? '';
    const view = q('.eb-view');
    view.setAttribute('style', phAttrs(`ep${e.id}`).replace(/^style="|"$/g, ''));
    if (src !== shownStill || !pics.childElementCount) {
      shownStill = src;
      const old = Array.from(pics.children);
      const drop = (): void => { old.forEach(x => x.remove()); };
      if (src) {
        // the old picture stays until the new one is decoded, then the new one slides over it
        const img = document.createElement('img');
        img.alt = '';
        img.decoding = 'async';
        img.className = 'wait';
        img.addEventListener('load', () => {
          img.className = dir && !RM() ? (dir > 0 ? 'in-r' : 'in-l') : '';
          window.setTimeout(drop, dir && !RM() ? 320 : 0);
          // anything older than the picture now showing can go too
          while (img.previousElementSibling && !old.includes(img.previousElementSibling)) img.previousElementSibling.remove();
        }, { once: true });
        img.addEventListener('error', () => { drop(); img.remove(); }, { once: true });
        img.src = src;
        pics.append(img);
      } else drop();
    }
    if (dir && !RM()) {
      const words = q('.eb-in');
      words.classList.remove('in-r', 'in-l');
      void words.offsetWidth;
      words.classList.add(dir > 0 ? 'in-r' : 'in-l');
    }
    // the neighbours' pictures, so the next step is instant
    const list = eps();
    const i = list.findIndex(x => x.id === e.id);
    for (const n of [list[i + 1], list[i - 1]]) { const u = n && still(n, 1280); if (u) new Image().src = u; }
  }

  /** Bring the selected frame and map square into view inside their own strips (the page does not move). */
  function reveal(smooth: boolean): void {
    const item = reel.querySelector<HTMLElement>('.eb-it.sel');
    if (item && reel.clientWidth) reel.scrollTo({ left: item.offsetLeft - (reel.clientWidth - item.offsetWidth) / 2, behavior: smooth && !RM() ? 'smooth' : 'auto' });
    const tabs = el.querySelector<HTMLElement>('#seasontabs');
    const tab = tabs?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (tabs && tab && tabs.scrollWidth > tabs.clientWidth) tabs.scrollLeft = Math.max(0, tab.offsetLeft - (tabs.clientWidth - tab.offsetWidth) / 2);
  }

  function select(id: string, focusIn?: HTMLElement): void {
    const list = eps();
    const from = list.findIndex(e => e.id === selected);
    const to = list.findIndex(e => e.id === id);
    if (to < 0) return;
    if (id !== selected) {
      selected = id;
      paintStage(to > from ? 1 : -1);
      paintState();
      reveal(true);
    }
    focusIn?.querySelector<HTMLElement>(`[data-pick="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  }

  function step(by: number, focusIn?: HTMLElement): void {
    const list = eps();
    const i = list.findIndex(e => e.id === selected);
    const n = list[Math.max(0, Math.min(list.length - 1, i + by))];
    if (n) select(n.id, focusIn);
  }

  function showSeason(n: number): void {
    const dir = n > state.season ? 'in-r' : 'in-l';
    state = { ...state, season: n, detailed: false };
    selected = pickInSeason(eps(), undefined, state.nextUpId)?.id;
    buildSeason();
    paintStage(0);
    paintState();
    reveal(false);
    if (!RM()) { panel.classList.remove('in-r', 'in-l'); void panel.offsetWidth; panel.classList.add(dir); }
    o.onSeason(n);
  }

  let getting = false;
  async function get(action: GetAction, button: HTMLButtonElement): Promise<void> {
    const e = current();
    if (!e || getting) return;
    getting = true;
    button.setAttribute('aria-busy', 'true');
    await o.get(action, e);
    getting = false;
    button.removeAttribute('aria-busy');
    paintState();
  }

  /* ── events ── */
  let swiped = false;
  el.addEventListener('click', ev => {
    const t = ev.target as Element;
    if (swiped && t.closest('.eb-view')) { ev.preventDefault(); swiped = false; return; }
    const tab = t.closest<HTMLElement>('[data-season]');
    if (tab) { const n = Number(tab.dataset.season); if (n !== state.season) showSeason(n); return; }
    const pick = t.closest<HTMLElement>('[data-pick]');
    if (pick) { select(pick.dataset.pick ?? ''); return; }
    const s = t.closest<HTMLElement>('[data-step]');
    if (s) { step(Number(s.dataset.step)); return; }
    const g = t.closest<HTMLButtonElement>('[data-get]');
    if (g) { void get(g.dataset.get as GetAction, g); return; }
    const w = t.closest<HTMLElement>('[data-epwatch]');
    if (w) o.onToggleWatched(w.dataset.epwatch ?? '');
  });

  el.addEventListener('keydown', ev => {
    const t = ev.target as Element;
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const tab = t.closest<HTMLElement>('#seasontabs [role="tab"]');
    if (tab) {
      const tabs = Array.from(el.querySelectorAll<HTMLElement>('#seasontabs [role="tab"]'));
      const i = tabs.indexOf(tab);
      const j = ev.key === 'ArrowRight' ? (i + 1) % tabs.length : ev.key === 'ArrowLeft' ? (i - 1 + tabs.length) % tabs.length : ev.key === 'Home' ? 0 : ev.key === 'End' ? tabs.length - 1 : -1;
      if (j < 0) return;
      ev.preventDefault();
      showSeason(Number(tabs[j]?.dataset.season));
      (tabs[j] as HTMLElement).focus();
      return;
    }
    const by = ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowLeft' ? -1 : ev.key === 'Home' ? -1e6 : ev.key === 'End' ? 1e6 : 0;
    if (!by) return;
    const strip = t.closest<HTMLElement>('.eb-map, .eb-reel');
    if (!strip && !t.closest('.eb-stage')) return;
    ev.preventDefault();
    step(by, strip ?? undefined);
  });

  // swipe the big picture on a touch screen
  const screen = q('.eb-screen');
  let downX: number | null = null;
  screen.addEventListener('pointerdown', ev => { swiped = false; downX = ev.pointerType === 'mouse' ? null : ev.clientX; });
  screen.addEventListener('pointerup', ev => {
    if (downX === null) return;
    const dx = ev.clientX - downX;
    downX = null;
    if (Math.abs(dx) > 50) { swiped = true; step(dx < 0 ? 1 : -1); }
  });
  screen.addEventListener('pointercancel', () => { downX = null; });

  buildTabs();
  buildSeason();
  paintStage(0);
  paintState();
  // the strip has no width until the page is on screen
  requestAnimationFrame(() => reveal(false));

  return {
    el,
    get selectedId() { return selected; },
    update(next) {
      state = next;
      buildTabs();
      const list = eps();
      if (!list.some(e => e.id === selected)) selected = pickInSeason(list, undefined, state.nextUpId)?.id;
      if (built !== `${state.season}:${list.map(e => e.id).join()}`) { buildSeason(); reveal(false); }
      const e = current();
      if (e) {
        q('.eb-words h3').textContent = e.name;
        if (e.overview) q('.eb-ov').textContent = e.overview;
        if ((still(e, 1280) ?? '') !== shownStill) paintStage(0);
      }
      paintState();
    },
  };
}
