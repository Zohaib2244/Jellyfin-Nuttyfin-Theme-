/**
 * TV Requests (Seerr): your requests and where they are, then Discover rows to find something new.
 * The owner also gets "Waiting for your yes": OK opens the same approve review as the browser (seasons, quality).
 * Every poster opens the TV request page (#/discover/...). Fails soft when Seerr is not there.
 */
import type { DeskRequest, DiscoverItem, DiscoverRail, SeerrCapabilities } from '../../api/desk-types';
import { html, type SafeHtml } from '../../lib/html';
import type { Page } from '../../pages/types';
import { openApproveReview } from '../../pages/requests/review';
import { requestCard, seerrCard, seerrHero, seerrKey, withFacts } from '../seerr';
import { followFocus, quiet, row } from '../ui';

const RAILS: ReadonlyArray<{ id: DiscoverRail; label: string }> = [
  { id: 'trending', label: 'Trending' },
  { id: 'movies', label: 'Popular films' },
  { id: 'tv', label: 'Popular shows' },
  { id: 'movies-upcoming', label: 'Films coming soon' },
  { id: 'tv-upcoming', label: 'Shows coming soon' },
];

const page: Page = {
  title: 'Requests',
  async render(ctx) {
    const seerr = ctx.backend.seerr;
    ctx.shell.setAmbient(null);
    const caps: SeerrCapabilities | null = await seerr.capabilities().catch(() => null);
    const el = document.createElement('div');
    el.className = 'tv-page tv-home';
    if (!caps) {
      el.innerHTML = html`<div class="tv-hero in"><h1 class="tv-htitle">Requests</h1><p class="tv-meta">The request service is not answering right now. Try again in a little while.</p></div>`.value;
      return el;
    }
    const admin = caps.perms.manageRequests;
    const [all, ...rails] = await Promise.all([
      seerr.allRequests({ scope: admin ? 'all' : 'mine', max: 200 }).catch(() => ({ items: [] as DeskRequest[], total: 0 })),
      ...RAILS.map(r => seerr.discoverRail(r.id, 1, ctx.signal).catch(() => ({ items: [] as DiscoverItem[], page: 1, totalPages: 1 }))),
    ]);
    const mine = all.items.filter(r => r.requestedById === caps.userId);
    const waiting = admin ? all.items.filter(r => r.requestStatus === 1).sort((a, b) => a.createdAt.localeCompare(b.createdAt)) : [];
    // mine: still on their way first, then what arrived, newest first; a TV row only needs the latest few
    const open = (r: DeskRequest): boolean => r.state !== 'available' && r.state !== 'declined';
    const mineSorted = [...mine].sort((a, b) => Number(open(b)) - Number(open(a)) || b.createdAt.localeCompare(a.createdAt)).slice(0, 24);
    const [w, m] = await Promise.all([withFacts(ctx.backend, waiting.slice(0, 24), ctx.signal), withFacts(ctx.backend, mineSorted, ctx.signal)]);

    const extra = new Map<string, SafeHtml>();
    for (const { r, s } of [...w, ...m]) extra.set(seerrKey(r), seerrHero({ ...r, title: r.title || 'Request' }, `${s.short}${r.requestedBy && admin && r.requestedById !== caps.userId ? ` · asked by ${r.requestedBy}` : ''}`));
    for (const p of rails) for (const d of p.items) if (!extra.has(seerrKey(d))) extra.set(seerrKey(d), seerrHero(d));
    let first = true;
    const f = (): boolean => { const v = first; first = false; return v; };

    el.innerHTML = html`<div class="tv-hero" id="tvhero" aria-live="polite"><h1 class="tv-htitle">Requests</h1><p class="tv-meta">Ask for films and shows that are not in the library yet</p></div>
      <div class="tv-rows" data-vscroll data-anchor="0">
        ${admin ? row('Waiting for your yes', w.map(({ r, s }) => requestCard(r, s, { first: f(), who: r.requestedBy ? `asked by ${r.requestedBy}` : '' }))) : ''}
        ${row('Your requests', m.map(({ r, s }) => requestCard(r, s, { first: f() })))}
        ${RAILS.map((r, i) => row(r.label, (rails[i]?.items ?? []).map(d => seerrCard(d, { first: f() }))))}
        ${!w.length && !m.length && rails.every(p => !p.items.length) ? quiet('Nothing to show. The request service may be busy.') : ''}
      </div>`.value;
    ctx.onDispose(followFocus(el, el.querySelector('#tvhero') as HTMLElement, new Map(), extra));

    // the owner's "yes": OK on a waiting request opens the review instead of its page
    el.addEventListener('click', e => {
      const card = (e.target as HTMLElement).closest<HTMLElement>('[data-req]');
      const r = card && waiting.find(x => String(x.id) === card.dataset.req);
      if (!r || !admin) return;
      e.preventDefault();
      openApproveReview({ backend: ctx.backend, caps, toast: msg => ctx.shell.toast(msg), onDone: () => ctx.router.navigate(`/requests?at=${Date.now()}`, { replace: true }) }, r);
    });
    return el;
  },
};
export default page;
