/**
 * New to request (owner, 2026-12-05): new films and shows the library does NOT have yet, from Seerr. Pick Films,
 * Shows or Trending; each poster opens the usual request sheet (the Requests page's own dialog), and the Request
 * button opens it too. Things already asked for show their stage instead of a button. Seerr off -> a quiet note.
 */
import type { DiscoverItem } from '../../../api/desk-types';
import { html, raw, type SafeHtml } from '../../../lib/html';
import { icon } from '../../../ui/icons';
import { ic } from '../../common/icons';
import { openTitleSheet, type SheetEnv } from '../../requests/sheet';
import '../../requests/requests.css';
import { ph, seerrPoster } from '../art';
import { loadInto, quiet, skPosters, tileHead, type TileDef } from '../tile';

type Pick = 'movie' | 'tv' | 'trending';
const PICKS: ReadonlyArray<readonly [Pick, string]> = [['movie', 'New films'], ['tv', 'New shows'], ['trending', 'Trending']];
const MAX = 14;
const STATE_WORD = { requested: 'Requested', approved: 'On the way', downloading: 'On the way', declined: 'Declined' } as const;

/** Only what is not in the library yet (a show with some seasons missing still counts), most popular first as given. */
export function notInLibrary(list: readonly DiscoverItem[]): DiscoverItem[] {
  const seen = new Set<string>();
  return list.filter(r => {
    const k = `${r.mediaType}:${r.tmdbId}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return r.state !== 'available' && !(r.jellyfinId && !r.partial);
  });
}

export const askTile: TileDef = {
  id: 'ask', tab: 'home', title: 'New to request', icon: 'ask', place: [1, 9, 7, 4], minH: 0,
  mount(host, ctx) {
    let pick: Pick = 'movie';
    const seerr = ctx.backend.seerr;
    const year = ctx.now().getFullYear();
    const load = (p: Pick): Promise<DiscoverItem[]> => ctx.data.get(`ask:${p}`, async () => {
      const pages = p === 'trending'
        ? await Promise.all([seerr.discoverRail('trending', 1, ctx.signal), seerr.discoverRail('trending', 2, ctx.signal)])
        : await Promise.all([1, 2].map(n => seerr.browse({ mediaType: p, genres: [], sort: 'popularity.desc', fromYear: year - 1 }, n, ctx.signal)));
      return notInLibrary(pages.flatMap(x => x.items)).slice(0, MAX);
    });
    interface D { on: boolean; list: DiscoverItem[] }
    let env: SheetEnv | null = null;

    loadInto<D>(host, ctx, {
      head: tileHead('ask', 'ask', 'New to request'),
      skeleton: skPosters(6),
      padCls: 'ask',
      async fetch() {
        if (!(await ctx.data.seerrOn())) return { on: false, list: [] };
        const caps = await seerr.capabilities().catch(() => null);
        env = {
          backend: ctx.backend, caps, quota: () => seerr.quota(),
          onChanged: () => { ctx.data.forget(`ask:${pick}`, 'myDesk'); void repaint(); },
          toast: m => ctx.shell.toast(m, 'check'),
          showMine: () => ctx.router.navigate('/requests'),
        };
        return { on: true, list: await load(pick) };
      },
      render: d => paint(d),
      after(el) {
        const ac = new AbortController();
        el.addEventListener('click', e => {
          const t = e.target as Element;
          const chip = t.closest<HTMLElement>('[data-askpick]');
          if (chip) {
            const next = chip.dataset.askpick as Pick;
            if (next !== pick) { pick = next; void repaint(true); }
            return;
          }
          const card = t.closest<HTMLElement>('[data-ask]');
          if (card && env) {
            e.preventDefault();
            const [type, id] = (card.dataset.ask ?? '').split(':');
            openTitleSheet(env, { mediaType: type === 'tv' ? 'tv' : 'movie', tmdbId: Number(id), title: card.dataset.title });
          }
        }, { signal: ac.signal });
        el.addEventListener('keydown', e => {
          const t = e.target as HTMLElement;
          if (!t.matches('[data-askpick]') || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
          e.preventDefault();
          const all = Array.from(el.querySelectorAll<HTMLElement>('[data-askpick]'));
          const i = all.indexOf(t) + (e.key === 'ArrowRight' ? 1 : -1);
          all[(i + all.length) % all.length]?.click();
        }, { signal: ac.signal });
        return () => ac.abort();
      },
      empty: html`${quiet('Nothing new to ask for right now.')}`,
    });

    async function repaint(focusChip = false): Promise<void> {
      const pad = host.querySelector<HTMLElement>('.pad');
      if (!pad) return;
      pad.querySelector('.hstrip')?.setAttribute('aria-busy', 'true');
      const list = await load(pick).catch(() => null);
      if (ctx.signal.aborted) return;
      pad.innerHTML = (list ? paint({ on: true, list }) : html`${head()}${chips()}${quiet('Requests did not answer. Try again in a moment.')}`).value;
      if (focusChip) pad.querySelector<HTMLElement>(`[data-askpick="${pick}"]`)?.focus({ preventScroll: true });
    }

    function head(): SafeHtml {
      return html`<h2 class="tl" id="h-ask">${icon('ask')}New to request<span class="more"><a class="linkbtn" href="#/requests/discover">Discover${icon('next')}</a></span></h2>`;
    }
    function chips(): SafeHtml {
      return html`<div class="mchips" role="radiogroup" aria-label="Show">${PICKS.map(([k, l]) => html`<button class="mood" type="button" role="radio" aria-checked="${String(k === pick)}" tabindex="${k === pick ? 0 : -1}" data-askpick="${k}">${icon(k === 'tv' ? 'tv' : k === 'movie' ? 'film' : 'spark')}${l}</button>`)}</div>`;
    }
    function card(r: DiscoverItem): SafeHtml {
      const st = r.state && r.state !== 'available' ? r.state : null;
      const kind = r.mediaType === 'tv' ? 'Show' : 'Film';
      return html`<li class="aski"><a href="#/requests/discover" data-ask="${r.mediaType}:${r.tmdbId}" data-title="${r.title}" aria-label="${r.title}, ${kind}${r.year ? `, ${r.year}` : ''}${st ? `, ${STATE_WORD[st]}` : ', not in the library'}. Open to request">
        <span class="pst ph" ${ph(`tmdb${r.tmdbId}`, r.title)}>${r.rating ? html`<span class="askr">${ic('star')}${r.rating.toFixed(1)}</span>` : ''}${seerrPoster(r, 'w342') ? raw(`<img src="${seerrPoster(r, 'w342')}" alt="" loading="lazy" decoding="async">`) : ''}</span>
        <span class="askt"><b>${r.title}</b><small>${[kind, r.year].filter(Boolean).join(' · ')}</small></span>
        ${st ? html`<span class="chip ${st === 'declined' ? 'declined' : 'requested'} askst">${STATE_WORD[st]}</span>` : html`<span class="btn sm askbtn" aria-hidden="true">${icon('plus')}Request</span>`}
      </a></li>`;
    }
    function paint(d: D): SafeHtml {
      if (!d.on) return html`${head()}${quiet('Requests are not available right now, so there is nothing to ask for here.')}`;
      return html`${head()}${chips()}${d.list.length ? html`<ul class="askl hstrip" aria-label="${PICKS.find(p => p[0] === pick)?.[1] ?? ''} you can request">${d.list.map(card)}</ul>` : quiet(pick === 'trending' ? 'Everything trending is already here. Nice.' : `You already have every popular new ${pick === 'tv' ? 'show' : 'film'}.`)}`;
    }
  },
};
