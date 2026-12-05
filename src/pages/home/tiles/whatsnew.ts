/**
 * Recently added (owner, 2026-12-05: shorter, and a new look): an "arrivals line". A thin rail runs across the tile with
 * a dot and a short stamp for when each title landed ("Today", "2d", "3w"), and its poster hangs under the dot, newest
 * on the left. One compact row that scrolls sideways; "See all" opens the Newly Added tab. Watched films follow the
 * Recently added setting (Keep / Mark / Remove).
 */
import type { Title } from '../../../api/types';
import { parseDate } from '../../../lib/format';
import { html, type SafeHtml } from '../../../lib/html';
import { applyWatched, showSeenMark } from '../../../state/prefs';
import { seenTag } from '../../../ui/seen';
import { detailsPath, img, ph, posterUrl } from '../art';
import { loadInto, skPosters, tileHead, type TileDef } from '../tile';

const TITLE = 'Recently added';
const MAX = 16;

export const whatsNewTile: TileDef = {
  id: 'new', tab: 'home', title: TITLE, icon: 'spark', place: [1, 6, 7, 3], minH: 0, watched: 'recent',
  mount(host, ctx) {
    loadInto<Title[]>(host, ctx, {
      head: tileHead('new', 'spark', TITLE),
      skeleton: skPosters(6),
      padCls: 'arr',
      fetch: () => ctx.data.latest(),
      render: all => {
        const list = applyWatched(all, 'recent').slice(0, MAX);
        return list.length ? view(list, ctx.now()) : null;
      },
      empty: html`<p class="quiet">The library is empty for now. New films and shows will show up here as they land.</p>`,
    });
  },
};

/** "Today", "Yesterday", "3d", "2w", "5mo": short enough to sit on the rail. */
export function stamp(added: string | undefined, now: Date): string {
  const d = parseDate(added);
  if (!d) return '';
  const days = Math.floor((now.getTime() - d.getTime()) / 864e5);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 14) return `${days}d`;
  if (days < 60) return `${Math.round(days / 7)}w`;
  return `${Math.round(days / 30)}mo`;
}

function view(list: Title[], now: Date): SafeHtml {
  const fresh = (t: Title): boolean => { const d = parseDate(t.added); return !!d && now.getTime() - d.getTime() < 36 * 36e5; };
  return html`${tileHead('new', 'spark', TITLE, { count: `${list.length} newest`, more: { label: 'See all', tab: 'new' } })}
    <ol class="arrl hstrip" aria-label="Newest first">${list.map(t => {
      const seen = showSeenMark(t, 'recent');
      const when = stamp(t.added, now);
      return html`<li class="arri${fresh(t) ? ' fresh' : ''}" data-id="${t.id}"><a href="#${detailsPath(t)}" aria-label="${t.name}, ${t.kind === 'series' ? 'show' : 'film'}${seen ? ', seen' : ''}${when ? `, added ${when === 'Today' || when === 'Yesterday' ? when.toLowerCase() : `${when} ago`}` : ''}">
        <span class="arrw" aria-hidden="true"><i></i>${when}</span>
        <span class="pst ph${seen ? ' is-seen' : ''}" ${ph(t.id, t.name)}>${t.kind === 'series' ? html`<span class="arrk">Show</span>` : ''}${img(posterUrl(t, 240))}${seen ? seenTag() : ''}</span>
        <b>${t.name}</b></a></li>`;
    })}</ol>`;
}
