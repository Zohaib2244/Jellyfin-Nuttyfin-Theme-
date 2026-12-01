/**
 * Seerr pieces for the TV: cards for titles that are not (all) in the library, their hero text, and request cards
 * that show where a request is. Every Seerr card opens #/discover/<movie|tv>/<tmdbId>, the TV request page.
 */
import { tmdbImage } from '../api';
import type { DeskRequest, DiscoverItem } from '../api/desk-types';
import type { SeerrResult } from '../api/types';
import { esc, html, raw, type SafeHtml } from '../lib/html';
import { ic } from '../pages/common/icons';
import { tmdbBackdrop } from '../pages/requests/ui';
import { requestStage, type Stage } from '../pages/requests/stage';
import type { Backend } from '../api/backend';
import { icon } from '../ui/icons';

export const seerrKey = (r: Pick<SeerrResult, 'mediaType' | 'tmdbId'>): string => `s:${r.mediaType}:${r.tmdbId}`;
export const seerrHref = (r: Pick<SeerrResult, 'mediaType' | 'tmdbId'>): string => `#/discover/${r.mediaType}/${r.tmdbId}`;

/** A small status word on the poster: what Seerr already knows about this title. */
function mark(r: Pick<SeerrResult, 'state' | 'partial'>): SafeHtml {
  switch (r.state) {
    case 'available': return html`<span class="tv-mark ok">${icon('check')}${r.partial ? 'Partly here' : 'In the library'}</span>`;
    case 'requested': return html`<span class="tv-mark wait">${icon('clock')}Requested</span>`;
    case 'approved': case 'downloading': return html`<span class="tv-mark info">${icon('dl')}On the way</span>`;
    default: return raw('');
  }
}

export function seerrCard(r: SeerrResult | DiscoverItem, opts: { first?: boolean; sub?: string } = {}): SafeHtml {
  const poster = tmdbImage(r.posterPath, 'w342');
  const bd = tmdbBackdrop((r as DiscoverItem).backdropPath, 'w1280') ?? '';
  return html`<a class="tv-card poster" href="${seerrHref(r)}" data-id="${seerrKey(r)}" data-bd="${bd}" ${opts.first ? raw('data-first') : ''} aria-label="${r.title}${r.year ? `, ${r.year}` : ''}${r.state ? `, ${r.state}` : ''}">
    <span class="tv-art">${poster ? raw(`<img src="${esc(poster)}" alt="" loading="lazy" decoding="async">`) : ''}<span class="tv-ph">${r.title}</span>${mark(r)}</span>
    ${opts.sub ? html`<span class="tv-cap"><small>${opts.sub}</small></span>` : ''}
  </a>`;
}

/** Hero text for a Seerr title (no logos from Seerr: the name, big). */
export function seerrHero(r: SeerrResult | DiscoverItem, line?: string): SafeHtml {
  const meta = [r.mediaType === 'tv' ? 'Show' : 'Film', r.year ? String(r.year) : ''].filter(Boolean).join(' · ');
  const rating = (r as DiscoverItem).rating;
  return html`<h1 class="tv-htitle">${r.title}</h1>
    <p class="tv-meta">${meta}${rating ? html` · ${ic('star')} ${rating.toFixed(1)}` : ''}${line ? ` · ${line}` : ''}</p>
    ${r.overview ? html`<p class="tv-over">${r.overview}</p>` : line ? '' : html`<p class="tv-over dim">Not in the library yet. Open it to request it.</p>`}`;
}

/** A request as a card: poster, and where it is ("Waiting for a yes", "Downloading 41%", "In the library"). */
export function requestCard(r: DeskRequest, s: Stage, opts: { first?: boolean; who?: string } = {}): SafeHtml {
  const poster = tmdbImage(r.posterPath, 'w342');
  const tone = s.group === 'pending' ? 'wait' : s.group === 'added' ? 'ok' : s.group === 'declined' || s.group === 'removed' ? 'bad' : 'info';
  return html`<a class="tv-card poster req" href="${seerrHref(r)}" data-id="${seerrKey(r)}" data-req="${r.id}" ${opts.first ? raw('data-first') : ''} aria-label="${r.title || 'Request'}: ${s.short}">
    <span class="tv-art">${poster ? raw(`<img src="${esc(poster)}" alt="" loading="lazy" decoding="async">`) : ''}<span class="tv-ph">${r.title}</span>
      ${s.percent != null ? html`<i class="tv-prog"><b style="width:${Math.max(3, s.percent)}%"></b></i>` : ''}</span>
    <span class="tv-cap"><small class="tv-st ${tone}">${s.short}</small>${opts.who ? html`<small>${opts.who}</small>` : ''}</span>
  </a>`;
}

/** Requests with their titles and artwork filled in (the list call only has TMDB ids), and where each one is. */
export async function withFacts(backend: Backend, list: DeskRequest[], signal?: AbortSignal): Promise<Array<{ r: DeskRequest; s: Stage }>> {
  const now = new Date();
  return Promise.all(list.map(async r => {
    const f = await backend.seerr.titleFacts(r.mediaType, r.tmdbId, signal).catch(() => null);
    if (f) { r.title ||= f.title; r.year ??= f.year; r.posterPath ??= f.posterPath; }
    return { r, s: requestStage(r, f, now) };
  }));
}
