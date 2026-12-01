/**
 * TV request page (#/discover/<movie|tv>/<tmdbId>): one film or show from Seerr, full screen.
 * Shows what Seerr knows (in the library, requested, downloading...), then the action:
 *   in the library -> Play / Open;  a film -> Request;  a show -> season chips (OK toggles) + Request N seasons.
 * Trailer and "Cancel my request" when they apply. The same rules as the browser sheet (requests/model.ts).
 */
import type { SeerrCapabilities, SeerrDetail } from '../../api/desk-types';
import { explainRequestError } from '../../api/seerr-desk';
import { html, raw, type SafeHtml } from '../../lib/html';
import { ic } from '../../pages/common/icons';
import type { Page, PageContext } from '../../pages/types';
import { blockedReason, quotaLeft, requestableSeasons, seasonList, takenText } from '../../pages/requests/model';
import { openTrailer } from '../../pages/requests/sheet';
import { titleStatus } from '../../pages/requests/stage';
import { tmdbBackdrop } from '../../pages/requests/ui';
import { icon } from '../../ui/icons';

/** "Request 3 seasons", "Request the whole show", "Pick a season". */
export function requestLabel(type: 'movie' | 'tv', picked: number, open: number, everything: boolean): string {
  if (type === 'movie') return 'Request this film';
  if (picked === 0) return 'Pick a season';
  if (picked === open) return everything ? 'Request the whole show' : `Request all ${open} missing season${open === 1 ? '' : 's'}`;
  return `Request ${picked} season${picked === 1 ? '' : 's'}`;
}

const page: Page = {
  title: 'Request',
  async render(ctx: PageContext) {
    const type = ctx.params.type === 'tv' ? 'tv' : 'movie';
    const tmdbId = Number(ctx.params.id);
    const seerr = ctx.backend.seerr;
    const [d, caps, quota] = await Promise.all([
      seerr.detail(type, tmdbId, ctx.signal).catch(() => null), seerr.capabilities().catch(() => null), seerr.quota().catch(() => null),
    ]);
    const el = document.createElement('div');
    el.className = 'tv-page tv-title';
    if (!d) {
      el.innerHTML = html`<div class="tv-hero in"><h1 class="tv-htitle">Could not find that one</h1><p class="tv-meta">The request service does not know it, or is not answering.</p></div>
        <div class="tv-acts"><a class="tv-btn" href="#/requests" data-first>${icon('back')}<span>Back to Requests</span></a></div>`.value;
      return el;
    }
    ctx.shell.setTitle(d.title);
    ctx.shell.setAmbient(tmdbBackdrop(d.backdropPath, 'w1280') ?? null);
    paint(d, caps);
    return el;

    function paint(d: SeerrDetail, caps: SeerrCapabilities | null): void {
      const specials = caps?.specials ?? false;
      const all = type === 'tv' ? seasonList(d, specials) : [];
      const open = type === 'tv' ? requestableSeasons(d, specials) : [];
      const block = blockedReason(d, caps, quotaLeft(quota, type));
      const status = titleStatus(d);
      const inLib = !!d.jellyfinId && (d.state === 'available' || d.partial);
      const picked = new Set(open.map(s => s.number));
      const meta = [type === 'tv' ? 'Show' : 'Film', d.year ? String(d.year) : '', d.runtimeMin ? `${d.runtimeMin} min` : d.seasonCount ? `${d.seasonCount} season${d.seasonCount === 1 ? '' : 's'}` : '', d.genres.slice(0, 2).join(', ')].filter(Boolean).join(' · ');
      const cast = (d.cast ?? []).slice(0, 4).map(c => c.name).join(', ');
      const canAsk = !block && (type === 'movie' || open.length > 0);
      const chip = (n: number, name: string, taken: string): SafeHtml => taken
        ? html`<span class="tv-chip taken" aria-disabled="true">${name}<small>${taken}</small></span>`
        : html`<button type="button" class="tv-chip on" data-pick="${n}" aria-pressed="true">${ic('check')}${name}</button>`;

      el.innerHTML = html`<div class="tv-rows" data-vscroll data-anchor="0">
        <section class="tv-detail" data-row>
          <div class="tv-hero in">
            <h1 class="tv-htitle">${d.title}</h1>
            <p class="tv-meta">${meta}${d.rating ? html` · ${ic('star')} ${d.rating.toFixed(1)}` : ''}</p>
            ${status ? html`<p class="tv-status ${status.tone}">${status.text}</p>` : ''}
            ${d.overview ? html`<p class="tv-over">${d.overview}</p>` : ''}
            ${cast ? html`<p class="tv-meta">Starring ${cast}</p>` : ''}
          </div>
          <div class="tv-acts">
            ${inLib ? html`<a class="tv-btn ${canAsk ? '' : 'primary'}" href="#/title/${d.jellyfinId}" ${canAsk ? '' : raw('data-first')}>${icon('play')}<span>${type === 'movie' ? 'Watch it' : 'Open in the library'}</span></a>` : ''}
            ${canAsk ? html`<button type="button" class="tv-btn primary" id="tvask" data-first>${icon('ask')}<span id="tvasklbl">${requestLabel(type, picked.size, open.length, open.length === all.length)}</span></button>` : ''}
            ${d.trailer ? html`<button type="button" class="tv-btn" id="tvtrailer" ${!inLib && !canAsk ? raw('data-first') : ''}>${icon('play')}<span>Trailer</span></button>` : ''}
            ${d.myRequestId != null ? html`<button type="button" class="tv-btn" id="tvcancel">${icon('x')}<span>Cancel my request</span></button>` : ''}
          </div>
          ${block && !(status && block.tone === 'info') ? html`<p class="tv-note ${block.tone}">${block.text}</p>` : ''}
        </section>
        ${canAsk && type === 'tv' && all.length > 1 ? html`<section class="tv-row chips" data-row><h2>Seasons to request · OK to add or remove one</h2>
          <div class="tv-track" data-track>${all.map(s => chip(s.number, s.name || `Season ${s.number}`, open.some(o => o.number === s.number) ? '' : takenText(s)))}</div></section>` : ''}
      </div>`.value;

      const lbl = el.querySelector<HTMLElement>('#tvasklbl');
      const ask = el.querySelector<HTMLButtonElement>('#tvask');
      el.onclick = e => {
        const t = e.target as HTMLElement;
        const pick = t.closest<HTMLElement>('[data-pick]');
        if (pick) {
          const n = Number(pick.dataset.pick);
          if (picked.has(n)) picked.delete(n); else picked.add(n);
          const on = picked.has(n);
          pick.classList.toggle('on', on);
          pick.setAttribute('aria-pressed', String(on));
          pick.innerHTML = html`${on ? ic('check') : ''}${(pick.textContent ?? '').trim()}`.value;
          if (lbl) lbl.textContent = requestLabel(type, picked.size, open.length, open.length === all.length);
          if (ask) ask.disabled = type === 'tv' && picked.size === 0;
          return;
        }
        if (t.closest('#tvtrailer') && d.trailer) { openTrailer(d.title, d.trailer.key); return; }
        if (t.closest('#tvask') && ask && !ask.disabled) { void request(); return; }
        if (t.closest('#tvcancel') && d.myRequestId != null) void cancel(d.myRequestId);
      };

      async function request(): Promise<void> {
        if (!ask) return;
        ask.disabled = true;
        if (lbl) lbl.textContent = 'Sending…';
        const seasons = type === 'tv' ? (picked.size === all.length && open.length === all.length ? 'all' : [...picked].sort((a, b) => a - b)) : undefined;
        try {
          const r = await seerr.createRequest({ mediaType: type, tmdbId, ...(seasons ? { seasons } : {}) });
          ctx.shell.toast(r.state === 'requested' ? `Requested ${d.title}. The owner will say yes soon.` : `${d.title} is approved and on its way`);
          await refresh();
        } catch (err) {
          ctx.shell.toast(explainRequestError(err).message);
          ask.disabled = false;
          if (lbl) lbl.textContent = requestLabel(type, picked.size, open.length, open.length === all.length);
        }
      }
      async function cancel(id: number): Promise<void> {
        try { await seerr.cancelRequest(id); ctx.shell.toast(`Cancelled the request for ${d.title}`); await refresh(); }
        catch { ctx.shell.toast('You can only cancel requests that are still waiting.'); }
      }
      async function refresh(): Promise<void> {
        const nd = await seerr.detail(type, tmdbId).catch(() => null);
        if (nd && el.isConnected) { paint(nd, caps); (el.querySelector<HTMLElement>('[data-first]') ?? el.querySelector<HTMLElement>('.tv-btn'))?.focus(); }
      }
    }
  },
};
export default page;
