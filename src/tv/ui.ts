/**
 * Building blocks for the TV pages: poster and landscape cards, rows, and the hero (the big title panel that
 * follows focus, like Netflix / Prime / Moonfin). Pure markup; pages wire the behaviour.
 */
import { imageUrl } from '../api';
import type { Episode, MediaItem, Title } from '../api/types';
import { runtime } from '../lib/format';
import { esc, html, raw, type SafeHtml } from '../lib/html';
import { ic } from '../pages/common/icons';
import { icon } from '../ui/icons';

const isEp = (m: MediaItem): m is Episode => m.kind === 'episode';

export function backdropOf(m: MediaItem, w = 1920): string {
  if (isEp(m)) return m.seriesImageTags.backdrop ? imageUrl(m.seriesId, 'Backdrop', { maxWidth: w, tag: m.seriesImageTags.backdrop, quality: 80 }) : '';
  return m.imageTags.backdrop ? imageUrl(m.id, 'Backdrop', { maxWidth: w, tag: m.imageTags.backdrop, quality: 80 }) : '';
}
export function posterOf(m: MediaItem, w = 360): string {
  if (isEp(m)) return m.seriesImageTags.primary ? imageUrl(m.seriesId, 'Primary', { maxWidth: w, tag: m.seriesImageTags.primary }) : '';
  return m.imageTags.primary ? imageUrl(m.id, 'Primary', { maxWidth: w, tag: m.imageTags.primary }) : '';
}
/** Landscape picture: an episode's own still, else a thumb, else the backdrop. */
export function wideOf(m: MediaItem, w = 640): string {
  if (isEp(m) && m.imageTags.primary) return imageUrl(m.id, 'Primary', { maxWidth: w, tag: m.imageTags.primary });
  if (m.imageTags.thumb) return imageUrl(m.id, 'Thumb', { maxWidth: w, tag: m.imageTags.thumb });
  return backdropOf(m, w);
}
export function logoOf(m: MediaItem): string {
  if (isEp(m)) return m.seriesImageTags.logo ? imageUrl(m.seriesId, 'Logo', { maxWidth: 700, tag: m.seriesImageTags.logo }) : '';
  return m.imageTags.logo ? imageUrl(m.id, 'Logo', { maxWidth: 700, tag: m.imageTags.logo }) : '';
}

export const titleHref = (m: MediaItem): string => (isEp(m) ? `#/title/${m.seriesId}?ep=${m.id}` : `#/title/${m.id}`);
export const epLabel = (e: Episode): string => `S${e.season} E${e.episode}${e.episodeEnd ? `–${e.episodeEnd}` : ''}`;

/** "2019 · PG-13 · 2 h 10 min · ★ 7.4 · Action, Drama" */
export function metaLine(m: MediaItem): string {
  if (isEp(m)) return [m.runtimeMin ? runtime(m.runtimeMin) : '', m.progress ? `${m.progress.remainingMin} min left` : ''].filter(Boolean).join(' · ');
  return [
    m.kind === 'series' ? (m.year ? `${m.year}${m.endYear && m.endYear !== m.year ? `–${m.endYear}` : m.status === 'Continuing' ? '–' : ''}` : '') : m.year ? String(m.year) : '',
    m.certification ?? '',
    m.kind === 'movie' && m.runtimeMin ? runtime(m.runtimeMin) : m.seasonCount ? `${m.seasonCount} season${m.seasonCount === 1 ? '' : 's'}` : '',
    m.genres.slice(0, 2).join(', '),
  ].filter(Boolean).join(' · ');
}

const img = (src: string, cls = ''): SafeHtml => (src ? raw(`<img${cls ? ` class="${cls}"` : ''} src="${esc(src)}" alt="" loading="lazy" decoding="async">`) : raw(''));
const prog = (m: MediaItem): SafeHtml => (m.progress ? html`<i class="tv-prog"><b style="width:${Math.max(3, m.progress.percent)}%"></b></i>` : raw(''));

/** Portrait poster card. */
export function posterCard(t: Title, first = false): SafeHtml {
  return html`<a class="tv-card poster" href="${titleHref(t)}" data-id="${t.id}" data-bd="${backdropOf(t)}" ${first ? raw('data-first') : ''} aria-label="${t.name}${t.year ? `, ${t.year}` : ''}">
    <span class="tv-art">${img(posterOf(t))}<span class="tv-ph">${t.name}</span>${t.played ? html`<span class="tv-seen">${icon('check')}</span>` : ''}${prog(t)}</span>
  </a>`;
}

/** Landscape card (continue watching, next up, episodes). */
export function wideCard(m: MediaItem, opts: { href?: string; first?: boolean; label?: string; sub?: string } = {}): SafeHtml {
  const title = opts.label ?? (isEp(m) ? m.seriesName : m.name);
  const sub = opts.sub ?? (isEp(m) ? `${epLabel(m)} · ${m.name}` : m.progress ? `${m.progress.remainingMin} min left` : (m as Title).year ? String((m as Title).year) : '');
  return html`<a class="tv-card wide" href="${opts.href ?? (isEp(m) || m.progress ? `#/watch/${m.id}` : titleHref(m))}" data-id="${m.id}" data-bd="${backdropOf(m)}" ${opts.first ? raw('data-first') : ''} aria-label="${title}${sub ? `, ${sub}` : ''}">
    <span class="tv-art">${img(wideOf(m))}<span class="tv-ph">${title}</span>${m.played ? html`<span class="tv-seen">${icon('check')}</span>` : ''}${prog(m)}</span>
    <span class="tv-cap"><b>${title}</b>${sub ? html`<small>${sub}</small>` : ''}</span>
  </a>`;
}

/** A titled row of cards that scrolls sideways; the shell keeps the focused card in the first column. */
export function row(title: string, cards: SafeHtml[], kind: 'poster' | 'wide' = 'poster'): SafeHtml {
  if (!cards.length) return raw('');
  return html`<section class="tv-row ${kind}" data-row><h2>${title}</h2><div class="tv-track" data-track>${cards}</div></section>`;
}

/** The hero: logo (or the name), meta, overview. Filled from whatever card is focused. */
export function heroInner(m: MediaItem): SafeHtml {
  const logo = logoOf(m);
  const name = isEp(m) ? m.seriesName : m.name;
  // the logo when there is one; the name stays underneath, hidden, and takes over if the logo fails to load
  return html`${logo ? html`<img class="tv-logo" src="${logo}" alt="${name}" onerror="this.nextElementSibling.hidden=false;this.remove()">` : ''}<h1 class="tv-htitle" ${logo ? raw('hidden') : ''}>${name}</h1>
    ${isEp(m) ? html`<p class="tv-hsub">${epLabel(m)} · ${m.name}</p>` : ''}
    <p class="tv-meta">${metaLine(m)}${!isEp(m) && m.rating ? html` · ${ic('star')} ${m.rating.toFixed(1)}` : ''}</p>
    ${m.overview ? html`<p class="tv-over">${m.overview}</p>` : ''}`;
}

/** Fill a hero element from the focused card, a moment after focus settles (scrolling fast through a row stays smooth).
 *  Library items come from `items`; anything else (Seerr titles, collections) from `extra`, already as markup. */
export function followFocus(root: HTMLElement, hero: HTMLElement, items: Map<string, MediaItem>, extra?: Map<string, SafeHtml>): () => void {
  let t = 0;
  let shown = '';
  const on = (e: FocusEvent): void => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-id]')?.dataset.id;
    if (!id || id === shown) return;
    const m = items.get(id);
    const x = m ? null : extra?.get(id);
    if (!m && !x) return;
    clearTimeout(t);
    t = window.setTimeout(() => {
      shown = id;
      hero.classList.remove('in');
      hero.innerHTML = (m ? heroInner(m) : (x as SafeHtml)).value;
      void hero.offsetWidth;
      hero.classList.add('in');
    }, 180);
  };
  root.addEventListener('focusin', on);
  return () => { clearTimeout(t); root.removeEventListener('focusin', on); };
}

export const quiet = (text: string): SafeHtml => html`<p class="tv-quiet">${text}</p>`;
