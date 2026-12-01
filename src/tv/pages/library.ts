/**
 * TV Films / Shows: a grid of posters with a few big sort choices on top, the hero following focus. More posters
 * load as focus nears the end (no "load more" button to hunt for).
 */
import type { ItemsQuery, MediaItem, SortKey, Title } from '../../api/types';
import { html } from '../../lib/html';
import type { Page, PageContext } from '../../pages/types';
import { MOOD_BY_KEY, MOODS } from '../../pages/home/nutbot/moods';
import { followFocus, posterCard, quiet } from '../ui';

const SORTS: ReadonlyArray<{ id: SortKey; label: string; desc: boolean }> = [
  { id: 'added', label: 'Newest', desc: true },
  { id: 'name', label: 'A to Z', desc: false },
  { id: 'rating', label: 'Top rated', desc: true },
  { id: 'year', label: 'Release year', desc: true },
  { id: 'random', label: 'Surprise me', desc: false },
];
const PAGE = 60;

export function libraryPage(kind: 'movie' | 'series'): Page {
  const noun = kind === 'movie' ? 'Films' : 'Shows';
  return {
    title: noun,
    async render(ctx: PageContext) {
      const sort = SORTS.find(s => s.id === ctx.query.get('sort')) ?? (SORTS[0] as (typeof SORTS)[number]);
      const genre = ctx.query.get('genre') ?? '';
      const is4k = kind === 'movie' && ctx.query.get('k') === '4k';
      const mood = MOOD_BY_KEY.get(ctx.query.get('mood') ?? '');
      const q = (start: number): ItemsQuery => ({ kind, sort: sort.id, descending: sort.desc, start, limit: PAGE, ...(genre ? { genres: [genre] } : {}), ...(is4k ? { is4k: true } : {}) });
      const [raw0, genres] = await Promise.all([
        mood ? ctx.backend.items({ ...q(0), limit: 600 }, ctx.signal) : ctx.backend.items(q(0), ctx.signal),
        ctx.backend.genres(kind, ctx.signal).catch(() => []),
      ]);
      const first = mood ? { ...raw0, items: raw0.items.filter(t => mood.test(t)), total: raw0.items.filter(t => mood.test(t)).length } : raw0;
      const items = new Map<string, MediaItem>(first.items.map(t => [t.id, t]));
      let loaded = first.items.length;
      let loading = false;

      ctx.shell.setAmbient(null);
    const el = document.createElement('div');
      el.className = 'tv-page tv-lib';
      const chip = (href: string, label: string, on: boolean, firstChip = false) =>
        html`<a class="tv-chip ${on ? 'on' : ''}" href="${href}" ${on && firstChip ? 'data-first' : ''}>${label}</a>`;
      const base = kind === 'movie' ? '#/films' : '#/shows';
      const qs = (s: string, g: string, o: { k?: boolean; mood?: string } = { k: is4k, mood: mood?.key }): string => {
        const p = new URLSearchParams(); if (s !== 'added') p.set('sort', s); if (g) p.set('genre', g); if (o.k) p.set('k', '4k'); if (o.mood) p.set('mood', o.mood);
        const x = p.toString(); return x ? `${base}?${x}` : base;
      };
      el.innerHTML = html`<div class="tv-hero small" id="tvhero" aria-live="polite"><h1 class="tv-htitle">${noun}</h1><p class="tv-meta">${first.total} ${mood ? `${mood.chip.toLowerCase()} picks` : 'in the library'}${genre ? ` · ${genre}` : ''}${is4k ? ' · 4K' : ''}</p></div>
        <div class="tv-rows" data-vscroll data-anchor="0">
          <section class="tv-row chips" data-row><div class="tv-track" data-track>${SORTS.map(s => chip(qs(s.id, genre), s.label, s.id === sort.id))}</div></section>
          <section class="tv-row chips" data-row><div class="tv-track" data-track>${chip(qs(sort.id, genre, { k: is4k }), 'Any mood', !mood)}${MOODS.filter(m => kind === 'movie' || m.key !== 'short').map(m => chip(qs(sort.id, genre, { k: is4k, mood: m.key }), m.chip, mood?.key === m.key))}${kind === 'movie' ? chip(qs(sort.id, genre, { k: !is4k, mood: mood?.key }), '4K only', is4k) : ''}</div></section>
          ${genres.length ? html`<section class="tv-row chips" data-row><div class="tv-track" data-track>${chip(qs(sort.id, ''), 'All genres', !genre)}${genres.slice(0, 24).map(g => chip(qs(sort.id, g.name), g.name, g.name === genre))}</div></section>` : ''}
          <div class="tv-grid" id="tvgrid" data-grid>${first.items.map((t, i) => posterCard(t, i === 0))}</div>
          ${first.items.length ? '' : quiet(`No ${noun.toLowerCase()} match that.`)}
        </div>`.value;
      const grid = el.querySelector('#tvgrid') as HTMLElement;
      ctx.onDispose(followFocus(el, el.querySelector('#tvhero') as HTMLElement, items));

      // each grid line is a "row" for the shell's scrolling: mark the first card of every line as it is laid out
      grid.addEventListener('focusin', e => {
        const card = (e.target as HTMLElement).closest<HTMLElement>('.tv-card');
        if (!card) return;
        const scroller = el.querySelector<HTMLElement>('[data-vscroll]') as HTMLElement;
        scroller.scrollTo({ top: Math.max(0, card.offsetTop - scroller.clientHeight * 0.18), behavior: 'smooth' });
        const idx = [...grid.children].indexOf(card);
        if (!mood && !loading && loaded < first.total && idx > loaded - 14) void more();
      });
      async function more(): Promise<void> {
        loading = true;
        const next = await ctx.backend.items(q(loaded), ctx.signal).catch(() => null);
        loading = false;
        if (!next?.items.length) return;
        for (const t of next.items) items.set(t.id, t);
        loaded += next.items.length;
        grid.insertAdjacentHTML('beforeend', next.items.map((t: Title) => posterCard(t).value).join(''));
      }
      return el;
    },
  };
}
