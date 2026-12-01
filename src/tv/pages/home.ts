/** TV Home: the hero up top follows focus; rows below (Continue watching, Next up, new films and shows, picks). */
import type { MediaItem } from '../../api/types';
import { html } from '../../lib/html';
import type { Page } from '../../pages/types';
import { followFocus, posterCard, quiet, row, wideCard } from '../ui';

const page: Page = {
  title: 'Home',
  async render(ctx) {
    const b = ctx.backend;
    const [resume, next, films, shows, picks] = await Promise.all([
      b.resume(16).catch(() => []), b.nextUp(16).catch(() => []),
      b.latest({ kind: 'movie', limit: 20 }).catch(() => []), b.latest({ kind: 'series', limit: 20 }).catch(() => []),
      b.suggestions(20).catch(() => []),
    ]);
    const items = new Map<string, MediaItem>();
    for (const m of [...resume, ...next, ...films, ...shows, ...picks]) items.set(m.id, m);
    // an episode already in Continue watching should not show again in Next up
    const resumeIds = new Set(resume.map(m => m.id));
    const nextOnly = next.filter(e => !resumeIds.has(e.id));
    let first = true;
    const f = (): boolean => { const v = first; first = false; return v; };

    ctx.shell.setAmbient(null);
    const el = document.createElement('div');
    el.className = 'tv-page tv-home';
    el.innerHTML = html`<div class="tv-hero" id="tvhero" aria-live="polite"></div>
      <div class="tv-rows" data-vscroll data-anchor="0">
        ${row('Continue watching', resume.map(m => wideCard(m, { first: f() })), 'wide')}
        ${row('Next up', nextOnly.map(m => wideCard(m, { first: f() })), 'wide')}
        ${row('New films', films.map(t => posterCard(t, f())))}
        ${row('New shows', shows.map(t => posterCard(t, f())))}
        ${row('Picked for you', picks.map(t => posterCard(t, f())))}
        ${items.size ? '' : quiet('Nothing here yet. Add some films or shows to the library.')}
      </div>`.value;
    ctx.onDispose(followFocus(el, el.querySelector('#tvhero') as HTMLElement, items));
    return el;
  },
};
export default page;
