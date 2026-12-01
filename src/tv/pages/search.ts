/**
 * TV search: an on-screen keyboard (the remote has no letters), results on the right as you type.
 * A real keyboard works too: letters, Backspace. Empty search shows some picks to browse instead.
 */
import type { MediaItem, Title } from '../../api/types';
import { html } from '../../lib/html';
import type { Page } from '../../pages/types';
import { icon } from '../../ui/icons';
import { followFocus, posterCard, quiet } from '../ui';

const KEYS = 'abcdefghijklmnopqrstuvwxyz1234567890'.split('');

const page: Page = {
  title: 'Search',
  async render(ctx) {
    let query = ctx.query.get('q') ?? '';
    const items = new Map<string, MediaItem>();
    const el = document.createElement('div');
    el.className = 'tv-page tv-search';
    el.innerHTML = html`<div class="tv-kb">
        <p class="tv-q" id="tvq" aria-live="polite"></p>
        <div class="tv-keys" role="group" aria-label="Keyboard">${KEYS.map((k, i) => html`<button type="button" class="tv-key" data-key="${k}" ${i === 0 ? 'data-first' : ''}>${k}</button>`)}
          <button type="button" class="tv-key wide" data-key=" " aria-label="Space"><span>Space</span></button>
          <button type="button" class="tv-key wide" data-key="del" aria-label="Delete">${icon('bksp')}<span>Delete</span></button>
          <button type="button" class="tv-key wide" data-key="clear" aria-label="Clear">${icon('x')}<span>Clear</span></button>
        </div>
      </div>
      <div class="tv-results">
        <div class="tv-hero small" id="tvhero" aria-live="polite"></div>
        <div class="tv-rows" data-vscroll data-anchor="0"><div class="tv-grid" id="tvres" data-grid></div></div>
      </div>`.value;
    const qEl = el.querySelector('#tvq') as HTMLElement;
    const res = el.querySelector('#tvres') as HTMLElement;
    const hero = el.querySelector('#tvhero') as HTMLElement;
    ctx.onDispose(followFocus(el.querySelector('.tv-results') as HTMLElement, hero, items));

    let timer = 0;
    let run = 0;
    const paintQuery = (): void => { qEl.innerHTML = query ? html`${query}<i class="tv-caret"></i>`.value : html`<span class="ph">Type to search films and shows</span>`.value; };
    async function search(): Promise<void> {
      const my = ++run;
      const list: Title[] = query.trim().length >= 2
        ? await ctx.backend.search(query.trim(), 40, ctx.signal).catch(() => [])
        : await ctx.backend.suggestions(24).catch(() => []);
      if (my !== run) return;
      items.clear();
      for (const t of list) items.set(t.id, t);
      res.innerHTML = list.length ? list.map(t => posterCard(t).value).join('')
        : quiet(query.trim().length >= 2 ? `Nothing called "${query.trim()}" in the library.` : '').value;
      const q = query.trim();
      hero.innerHTML = q.length >= 2
        ? html`<h1 class="tv-htitle">${list.length ? `${list.length} for "${q}"` : 'Nothing found'}</h1><p class="tv-meta">${list.length ? 'Move right to the results' : 'Try another word'}</p>`.value
        : html`<h1 class="tv-htitle">Search</h1><p class="tv-meta">Type with the keyboard, or browse some picks</p>`.value;
      ctx.router.replaceQuery({ q: query || null });
    }
    const changed = (): void => { paintQuery(); clearTimeout(timer); timer = window.setTimeout(() => void search(), 320); };
    const press = (k: string): void => {
      if (k === 'del') query = query.slice(0, -1);
      else if (k === 'clear') query = '';
      else if (query.length < 60) query += k;
      changed();
    };
    el.addEventListener('click', e => { const k = (e.target as HTMLElement).closest<HTMLElement>('[data-key]')?.dataset.key; if (k != null) press(k); });
    el.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^[a-z0-9 ]$/i.test(e.key)) { e.preventDefault(); press(e.key.toLowerCase()); }
      else if (e.key === 'Backspace') { e.preventDefault(); press('del'); }
    });
    ctx.onDispose(() => clearTimeout(timer));
    ctx.shell.setAmbient(null);
    paintQuery();
    await search();
    return el;
  },
};
export default page;
