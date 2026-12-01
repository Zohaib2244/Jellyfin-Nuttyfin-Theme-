/**
 * TV title page: full-screen backdrop, logo, facts, overview and big buttons (Play/Resume, From the start, My list,
 * Watched). Shows get a season strip and an episode row; moving onto a season shows its episodes at once.
 * "More like this" at the bottom.
 */
import type { Episode, MediaItem, Season, Title } from '../../api/types';
import { html, raw, type SafeHtml } from '../../lib/html';
import type { Page, PageContext } from '../../pages/types';
import { icon } from '../../ui/icons';
import { youtubeId } from '../../pages/details/trailer';
import { openTrailer } from '../../pages/requests/sheet';
import { backdropOf, epLabel, heroInner, posterCard, row, wideCard } from '../ui';

/** What Play should start for a show: the episode in progress, else the first one not seen, else the first. */
export function playTarget(eps: readonly Episode[]): Episode | undefined {
  const real = eps.filter(e => !e.missing && e.season > 0);
  return real.find(e => e.progress) ?? real.find(e => !e.played) ?? real[0];
}

const page: Page = {
  title: 'Title',
  async render(ctx: PageContext) {
    const b = ctx.backend;
    const id = ctx.params.id as string;
    const [item, similar] = await Promise.all([b.item(id), b.similar(id, 16).catch(() => [] as Title[])]);
    const t = item as Title;
    ctx.shell.setTitle(t.name);
    ctx.shell.setAmbient(backdropOf(t) || null);
    const series = t.kind === 'series';
    let seasons: Season[] = [];
    let all: Episode[] = [];
    if (series) [seasons, all] = await Promise.all([b.seasons(id).catch(() => []), b.episodes(id).catch(() => [])]);
    const wantEp = ctx.query.get('ep');
    const target = series ? (all.find(e => e.id === wantEp) ?? playTarget(all)) : undefined;
    const startSeason = target?.season ?? seasons.find(s => s.number > 0)?.number ?? seasons[0]?.number ?? 1;

    const playHref = series ? (target ? `#/watch/${target.id}` : '') : `#/watch/${t.id}`;
    const resumeOf = series ? target : t;
    const playLabel = resumeOf?.progress ? `Resume${series && target ? ` ${epLabel(target)}` : ''}` : series && target ? `Play ${epLabel(target)}` : 'Play';

    const trailerId = (t.remoteTrailers ?? []).map(r => youtubeId(r.url)).find((x): x is string => !!x);
    const starring = [...new Set((t.people ?? []).filter(p => p.type === 'Actor').map(p => p.name))].slice(0, 4).join(', ');
    const el = document.createElement('div');
    el.className = 'tv-page tv-title';
    const btn = (attrs: SafeHtml, ic: Parameters<typeof icon>[0], label: string, cls = ''): SafeHtml =>
      html`<button type="button" class="tv-btn ${cls}" ${attrs}>${icon(ic)}<span>${label}</span></button>`;
    el.innerHTML = html`<div class="tv-rows" data-vscroll data-anchor="0">
      <section class="tv-detail" data-row>
        <div class="tv-hero in">${heroInner(t)}${starring ? html`<p class="tv-meta">Starring ${starring}</p>` : ''}</div>
        <div class="tv-acts">
          ${playHref ? html`<a class="tv-btn primary" href="${playHref}" data-first>${icon('play')}<span>${playLabel}</span></a>` : ''}
          ${resumeOf?.progress && playHref ? html`<a class="tv-btn" href="${playHref}?t=0">${icon('undo')}<span>From the start</span></a>` : ''}
          ${trailerId ? btn(raw('data-act="trailer"'), 'play', 'Trailer') : ''}
          ${btn(raw('data-act="fav"'), 'heart', t.favourite ? 'On my list' : 'My list', t.favourite ? 'on' : '')}
          ${btn(raw('data-act="seen"'), 'check', t.played ? 'Watched' : 'Mark watched', t.played ? 'on' : '')}
        </div>
      </section>
      ${series && seasons.length ? html`<section class="tv-row chips" data-row><h2>Seasons</h2><div class="tv-track" data-track>${seasons.map(s =>
        html`<button type="button" class="tv-chip ${s.number === startSeason ? 'on' : ''}" data-season="${s.number}">${s.number === 0 ? 'Specials' : `Season ${s.number}`}${s.unplayedCount ? html`<small>${s.unplayedCount} new</small>` : ''}</button>`)}</div></section>
        <div id="tveps"></div>` : ''}
      ${row('More like this', similar.map(s => posterCard(s)))}
    </div>`.value;

    const eps = el.querySelector<HTMLElement>('#tveps');
    let shownSeason = -1;
    const showSeason = (n: number): void => {
      if (!eps || n === shownSeason) return;
      shownSeason = n;
      const list = all.filter(e => e.season === n && !e.missing);
      const items = new Map<string, MediaItem>(list.map(e => [e.id, e]));
      eps.innerHTML = row(n === 0 ? 'Specials' : `Season ${n}`, list.map(e => wideCard(e, { href: `#/watch/${e.id}`, label: `${e.episode}. ${e.name}`, sub: [e.runtimeMin ? `${e.runtimeMin} min` : '', e.played ? 'Watched' : e.progress ? `${e.progress.remainingMin} min left` : ''].filter(Boolean).join(' · ') })), 'wide').value;
      void items;
      el.querySelectorAll<HTMLElement>('[data-season]').forEach(c => c.classList.toggle('on', Number(c.dataset.season) === n));
    };
    showSeason(startSeason);
    // moving along the season strip switches the episodes straight away (no need to press OK)
    el.addEventListener('focusin', e => {
      const s = (e.target as HTMLElement).closest<HTMLElement>('[data-season]');
      if (s) showSeason(Number(s.dataset.season));
    });
    // land on the wanted episode when one was asked for (from Continue watching / Next up)
    if (wantEp && target) setTimeout(() => el.querySelector<HTMLElement>(`[data-id="${target.id}"]`)?.setAttribute('data-first', ''), 0);

    el.addEventListener('click', e => {
      const b2 = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]');
      if (!b2) return;
      if (b2.dataset.act === 'trailer') { if (trailerId) openTrailer(t.name, trailerId); return; }
      void toggle(b2);
    });
    async function toggle(button: HTMLButtonElement): Promise<void> {
      const fav = button.dataset.act === 'fav';
      const on = !button.classList.contains('on');
      button.disabled = true;
      try {
        if (fav) await b.setFavourite(t.id, on); else await b.setPlayed(t.id, on);
        button.classList.toggle('on', on);
        (button.querySelector('span') as HTMLElement).textContent = fav ? (on ? 'On my list' : 'My list') : on ? 'Watched' : 'Mark watched';
        ctx.shell.toast(fav ? (on ? 'Added to My list' : 'Removed from My list') : on ? 'Marked as watched' : 'Marked as not watched');
      } catch { ctx.shell.toast('That did not work. Try again.'); }
      button.disabled = false;
      button.focus();
    }
    return el;
  },
};
export default page;
