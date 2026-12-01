/** TV "My list": favourite films and shows as two rows, with the hero following focus. */
import type { MediaItem } from '../../api/types';
import { html } from '../../lib/html';
import type { Page } from '../../pages/types';
import { followFocus, posterCard, quiet, row } from '../ui';

const page: Page = {
  title: 'My list',
  async render(ctx) {
    const [films, shows] = await Promise.all([
      ctx.backend.items({ kind: 'movie', favourite: true, sort: 'added', descending: true, limit: 100 }, ctx.signal).catch(() => null),
      ctx.backend.items({ kind: 'series', favourite: true, sort: 'added', descending: true, limit: 100 }, ctx.signal).catch(() => null),
    ]);
    const f = films?.items ?? [];
    const s = shows?.items ?? [];
    const items = new Map<string, MediaItem>([...f, ...s].map(t => [t.id, t]));
    ctx.shell.setAmbient(null);
    const el = document.createElement('div');
    el.className = 'tv-page tv-home';
    el.innerHTML = html`<div class="tv-hero" id="tvhero" aria-live="polite"><h1 class="tv-htitle">My list</h1><p class="tv-meta">Films and shows you saved with the heart</p></div>
      <div class="tv-rows" data-vscroll data-anchor="0">
        ${row('Films', f.map((t, i) => posterCard(t, i === 0)))}
        ${row('Shows', s.map((t, i) => posterCard(t, !f.length && i === 0)))}
        ${items.size ? '' : quiet('Nothing saved yet. Open a film or show and choose My list.')}
      </div>`.value;
    ctx.onDispose(followFocus(el, el.querySelector('#tvhero') as HTMLElement, items));
    return el;
  },
};
export default page;
