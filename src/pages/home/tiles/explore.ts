/** Explore tab: picks, mood navigation, short on time, On TV this week, "Because you watched", genre rows. */
import type { Episode, MediaItem, Title } from '../../../api/types';
import { clock, runtime } from '../../../lib/format';
import { html, raw, type SafeHtml } from '../../../lib/html';
import { icon } from '../../../ui/icons';
import { nutbot } from '../../../ui/nutbot';
import { slotOf } from '../copy';
import { detailsPath, img, ph, playPath, posterUrl, thumbUrl } from '../art';
import { bestFits, buildWeek, epLabel, firstBusyDay, groupByShow, startOfDay, type FitCandidate, type ShowGroup, type Week } from '../model';
import { applyWatched, getWatchedMode, isWatchedFilm, showSeenMark } from '../../../state/prefs';
import { seenTag } from '../../../ui/seen';
import { store } from '../../../lib/storage';
import { laneOf } from '../../library/filters';
import { MOODS, moodPicks, whyFor } from '../nutbot/moods';
import { openNutBot } from '../nutbot/launcher';
import { loadInto, quiet, skPosters, skRows, skStrip, tileHead, type TileDef } from '../tile';

/* ── helpers ── */
const metaOf = (t: Title): string => [t.kind === 'series' ? 'Show' : 'Film', t.year, t.kind === 'movie' && t.runtimeMin ? runtime(t.runtimeMin) : ''].filter(Boolean).join(' · ');

/** Poster cards in a horizontal strip. `why` adds a one-line reason under each. */
function posterStrip(list: readonly Title[], why?: (t: Title) => string): SafeHtml {
  return html`<div class="hstrip pstrip">${seenFilter(list).map(t => { const seen = showSeenMark(t, 'explore'); return html`<a class="nli" href="#${detailsPath(t)}" aria-label="${t.name}, ${metaOf(t)}${seen ? ', seen' : ''}${why ? `. ${why(t)}` : ''}">
    <span class="pst ph${seen ? ' is-seen' : ''}" ${ph(t.id, t.name)}>${img(posterUrl(t, 300))}${seen ? seenTag() : ''}</span>
    <span><b>${t.name}</b><small>${metaOf(t)}</small></span>${why ? html`<span class="whyl">${why(t)}</span>` : ''}</a>`; })}</div>`;
}
/** Explore's watched-films setting (Keep / Mark / Remove). */
const seenFilter = <T extends Title>(list: readonly T[]): T[] => applyWatched(list, 'explore');

/* Films, shows or both (owner, 2026-12-05: Explore must cover shows too). One choice shared by the mood and genre tiles. */
type Kind = 'all' | 'movie' | 'series';
const KINDS: ReadonlyArray<readonly [Kind, string]> = [['all', 'Both'], ['movie', 'Films'], ['series', 'Shows']];
const getKind = (): Kind => { const v = store.get<string>('explore.kind', 'all'); return v === 'movie' || v === 'series' ? v : 'all'; };
const kindArg = (): 'movie' | 'series' | undefined => { const k = getKind(); return k === 'all' ? undefined : k; };
const byKind = <T extends Title>(list: readonly T[], k = getKind()): T[] => (k === 'all' ? [...list] : list.filter(t => t.kind === k));
function kindSeg(): SafeHtml {
  const k = getKind();
  return html`<div class="seg kseg" role="radiogroup" aria-label="Films or shows">${KINDS.map(([v, l]) => html`<button type="button" role="radio" aria-checked="${String(v === k)}" tabindex="${v === k ? 0 : -1}" data-kind="${v}">${l}</button>`)}</div>`;
}

/** A row of single-choice chips (visible, keyboard-friendly: Tab to the group, arrows move, Enter/Space picks). */
function chips(name: string, items: ReadonlyArray<{ key: string; label: string; icon?: Parameters<typeof icon>[0] }>, selected: string): SafeHtml {
  return html`<div class="mchips" role="radiogroup" aria-label="${name}">${items.map(c => html`<button class="mood" type="button" role="radio" aria-checked="${String(c.key === selected)}" tabindex="${c.key === selected ? 0 : -1}" data-pick="${c.key}">${c.icon ? icon(c.icon) : ''}${c.label}</button>`)}</div>`;
}

/** Arrow keys inside a radiogroup move the selection (and the click handler does the rest). */
function radioKeys(root: HTMLElement, sel: string, signal: AbortSignal): void {
  root.addEventListener('keydown', e => {
    const t = e.target as HTMLElement;
    const group = t.closest('[role="radiogroup"]');
    if (!group || !t.matches(sel)) return;
    const all = Array.from(group.querySelectorAll<HTMLElement>(sel));
    const i = all.indexOf(t);
    let n = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = (i + 1) % all.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = (i - 1 + all.length) % all.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = all.length - 1;
    if (n < 0) return;
    e.preventDefault();
    all[n]?.click();
  }, { signal });
}

/* ── Picked for you ── */
export const recsTile: TileDef = {
  id: 'recs', tab: 'explore', watched: 'explore', title: 'Picked for you', icon: 'bot', place: [1, 1, 12, 4], minH: 0,
  mount(host, ctx) {
    loadInto<Title[]>(host, ctx, {
      head: tileHead('recs', 'bot', 'Picked for you'),
      skeleton: skStrip(5),
      padCls: 'sx',
      fetch: async () => seenFilter(await ctx.data.suggestions()).slice(0, 12),
      render(list) {
        if (!list.length) return null;
        return html`${tileHead('recs', 'bot', 'Picked for you', { arrows: list.length > 3 })}
          <div class="hstrip" role="list" aria-labelledby="h-recs">${list.map(t => html`<div class="rc" role="listitem">
            <a class="rcart ph${showSeenMark(t, 'explore') ? ' is-seen' : ''}" ${ph(t.id, t.name)} href="#${detailsPath(t)}" aria-label="${t.name}, ${metaOf(t)}${showSeenMark(t, 'explore') ? ', seen' : ''}. ${whyFor(t)}">${img(thumbUrl(t, 480))}<span class="src">${icon('bot')}For you</span>${showSeenMark(t, 'explore') ? seenTag() : ''}</a>
            <span><b>${t.name}</b><small>${metaOf(t)}</small></span>
            <p class="why">${whyFor(t)}${t.overview ? `. ${t.overview}` : ''}</p>
            <div class="rcacts"><a class="btn primary sm" href="#${playPath(t)}" aria-label="Play ${t.name}">${icon('play')}Play</a><a class="btn sm" href="#${detailsPath(t)}" aria-label="Details for ${t.name}">Details</a></div>
          </div>`)}</div>`;
      },
      empty: html`${quiet('No picks yet. Watch a few things and I will start guessing.')}`,
    });
  },
};

/* ── Your shows (owner, 2026-12-05): explore the shows already in the library, by where you are with them ── */
type ShowLane = 'watching' | 'not' | 'done' | 'top';
const SHOW_LANES: ReadonlyArray<readonly [ShowLane, string]> = [['watching', 'Watching'], ['not', 'Not started'], ['done', 'Caught up'], ['top', 'Best rated']];
export function showsIn(lane: ShowLane, all: readonly Title[], now = Date.now()): Title[] {
  if (lane === 'top') return [...all].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  return all.filter(t => { const l = laneOf(t, now); return lane === 'watching' ? l === 'watching' || l === 'new' : l === lane; });
}
function showWhy(t: Title, lane: ShowLane): string {
  const seasons = t.seasonCount ? `${t.seasonCount} season${t.seasonCount === 1 ? '' : 's'}` : '';
  const left = t.unplayedCount ?? 0;
  if (lane === 'watching') return left ? `${left} episode${left === 1 ? '' : 's'} left` : 'Keep going';
  if (lane === 'not') return [seasons, t.episodeCount ? `${t.episodeCount} episodes` : ''].filter(Boolean).join(' · ') || 'Not started yet';
  if (lane === 'done') return t.status === 'Continuing' ? 'All watched, still running' : 'All watched';
  return t.rating ? `Rated ${t.rating.toFixed(1)}${seasons ? ` · ${seasons}` : ''}` : seasons;
}

export const showsTile: TileDef = {
  id: 'shows', tab: 'explore', title: 'Your shows', icon: 'tv', place: [1, 5, 12, 4], minH: 0,
  mount(host, ctx) {
    let lane: ShowLane = 'watching';
    loadInto<Title[]>(host, ctx, {
      head: tileHead('shows', 'tv', 'Your shows'),
      skeleton: skPosters(7),
      padCls: 'sx',
      fetch: async () => {
        const all = await ctx.data.shows();
        if (!showsIn('watching', all).length) lane = showsIn('not', all).length ? 'not' : 'top';
        return all;
      },
      render: all => (all.length ? paint(all) : null),
      empty: html`${quiet('No shows in the library yet. Ask for one on the Requests page.')}`,
      after(el, all) {
        const ac = new AbortController();
        el.addEventListener('click', e => {
          const b = (e.target as Element).closest<HTMLElement>('[data-lane]');
          if (!b?.dataset.lane) return;
          lane = b.dataset.lane as ShowLane;
          const wrap = el.querySelector('.pad') as HTMLElement;
          wrap.innerHTML = paint(all).value;
          wrap.querySelector<HTMLElement>(`[data-lane="${lane}"]`)?.focus({ preventScroll: true });
        }, { signal: ac.signal });
        radioKeys(el, '[data-lane]', ac.signal);
        return () => ac.abort();
      },
    });
    function paint(all: Title[]): SafeHtml {
      const now = ctx.now().getTime();
      const list = showsIn(lane, all, now).slice(0, 16);
      const counts = new Map(SHOW_LANES.map(([k]) => [k, k === 'top' ? all.length : showsIn(k, all, now).length]));
      return html`${tileHead('shows', 'tv', 'Your shows', { count: `${all.length} in the library`, arrows: list.length > 5 })}
        <div class="mchips" role="radiogroup" aria-label="Which shows">${SHOW_LANES.map(([k, l]) => html`<button class="mood" type="button" role="radio" aria-checked="${String(k === lane)}" tabindex="${k === lane ? 0 : -1}" data-lane="${k}">${l}<span class="mcount">${String(counts.get(k) ?? 0)}</span></button>`)}</div>
        ${list.length ? posterStrip(list, t => showWhy(t, lane)) : quiet(lane === 'watching' ? 'You are not part-way through any show. Try Not started.' : lane === 'not' ? 'You have started every show here. Impressive.' : lane === 'done' ? 'No show finished yet.' : 'No shows yet.')}`;
    }
  },
};

/* ── Mood navigation ── */
const MOOD_CHIPS = MOODS.filter(m => ['cosy', 'funny', 'scary', 'kids', 'action', 'mind', 'feel', 'short', 'space', 'mystery', 'true', 'romance'].includes(m.key));

export const moodTile: TileDef = {
  id: 'mood', tab: 'explore', watched: 'explore', title: 'What are you in the mood for?', icon: 'smile', place: [1, 9, 12, 5], minH: 0,
  mount(host, ctx) {
    let sel = 'cosy';
    const library = (): Promise<Title[]> => ctx.data.get('library', async () => (await ctx.backend.items({ limit: 600, sort: 'rating', descending: true })).items);
    loadInto<Title[]>(host, ctx, {
      head: tileHead('mood', 'smile', 'What are you in the mood for?'),
      skeleton: skStrip(6),
      padCls: 'mood-t',
      fetch: library,
      render(lib) {
        if (!lib.length) return null;
        return paint(lib);
      },
      empty: html`${quiet('The library looks empty right now, so there is nothing to browse yet.')}`,
      after(el, lib) {
        const ac = new AbortController();
        el.addEventListener('click', e => {
          const t = e.target as HTMLElement;
          const kb = t.closest<HTMLElement>('[data-kind]');
          if (kb?.dataset.kind) {
            store.set('explore.kind', kb.dataset.kind);
            const wrap = el.querySelector('.pad') as HTMLElement;
            wrap.innerHTML = paint(lib).value;
            wrap.querySelector<HTMLElement>(`[data-kind="${kb.dataset.kind}"]`)?.focus({ preventScroll: true });
            return;
          }
          const b = t.closest<HTMLElement>('[data-pick]');
          if (b?.dataset.pick) {
            sel = b.dataset.pick;
            const wrap = el.querySelector('.pad') as HTMLElement;
            wrap.innerHTML = paint(lib).value;
            wrap.querySelector<HTMLElement>(`[data-pick="${sel}"]`)?.focus({ preventScroll: true });
          } else if (t.closest('[data-ask-bot]')) {
            openNutBot(ctx.backend, ctx.user, t.closest('button'), MOODS.find(m => m.key === sel)?.ask);
          }
        }, { signal: ac.signal });
        radioKeys(el, '[data-pick]', ac.signal);
        radioKeys(el, '[data-kind]', ac.signal);
        return () => ac.abort();
      },
    });
    function paint(lib: Title[]): SafeHtml {
      const mood = MOODS.find(m => m.key === sel) ?? (MOODS[0] as (typeof MOODS)[number]);
      const picks = moodPicks(seenFilter(byKind(lib)), mood, 14);
      return html`${tileHead('mood', 'smile', 'What are you in the mood for?', { count: picks.length ? `${picks.length} for "${mood.chip.toLowerCase()}"` : '', arrows: picks.length > 5 })}
        <div class="moodrow">${chips('Mood', MOOD_CHIPS.map(m => ({ key: m.key, label: m.chip, icon: m.icon })), sel)}
          ${kindSeg()}<button class="btn sm" type="button" data-ask-bot>${icon('chat')}Ask NutBot</button></div>
        ${picks.length ? posterStrip(picks, t => `${whyFor(t, mood)}`) : quiet(`Nothing in the library fits "${mood.chip.toLowerCase()}" yet. Try another mood.`)}`;
    }
  },
};

/* ── Short on time ── */
const BUDGETS = [15, 45, 90] as const;

export const shortTile: TileDef = {
  id: 'short', tab: 'explore', title: 'Short on time', icon: 'timer', place: [1, 14, 5, 5], minH: 0,
  mount(host, ctx) {
    const slot = slotOf(ctx.now());
    let budget: number = (['breakfast', 'lunch', 'school', 'early'] as string[]).includes(slot) ? 15 : (['late', 'midnight', 'morning'] as string[]).includes(slot) ? 45 : 90;
    const cands = async (): Promise<FitCandidate[]> => {
      const [movies, resume, next] = await Promise.all([ctx.data.unplayedMovies(), ctx.data.resume(), ctx.data.nextUp().catch(() => [] as Episode[])]);
      const out: FitCandidate[] = movies.filter(m => !m.progress).map(item => ({ item, minutes: item.runtimeMin, note: '' }));
      for (const r of resume) if (r.progress && r.progress.remainingMin > 0) out.push({ item: r as Title | Episode, minutes: r.progress.remainingMin, note: 'finish' });
      for (const e of next) if (e.runtimeMin) out.push({ item: e, minutes: e.runtimeMin, note: 'next' });
      return out;
    };
    loadInto<FitCandidate[]>(host, ctx, {
      head: tileHead('short', 'timer', 'Short on time'),
      skeleton: skRows(3),
      padCls: 'sht',
      fetch: cands,
      render: all => paint(all),
      after(el, all) {
        const ac = new AbortController();
        el.addEventListener('click', e => {
          const b = (e.target as Element).closest<HTMLElement>('[data-budget]');
          if (!b) return;
          budget = Number(b.dataset.budget);
          const wrap = el.querySelector('.pad') as HTMLElement;
          wrap.innerHTML = paint(all).value;
          wrap.querySelector<HTMLElement>(`[data-budget="${budget}"]`)?.focus({ preventScroll: true });
        }, { signal: ac.signal });
        radioKeys(el, '[data-budget]', ac.signal);
        return () => ac.abort();
      },
    });
    function paint(all: FitCandidate[]): SafeHtml {
      const now = ctx.now();
      const fits = bestFits(all, budget).slice(0, 4);
      const [f, ...rest] = fits;
      const seg = html`<div class="seg" role="radiogroup" aria-label="How long have you got?">${BUDGETS.map(v => html`<button type="button" role="radio" aria-checked="${String(v === budget)}" tabindex="${v === budget ? 0 : -1}" data-budget="${v}">${v} min</button>`)}</div>`;
      const label = (c: FitCandidate): string => {
        const it = c.item as MediaItem;
        const name = it.kind === 'episode' ? `${it.seriesName} ${epLabel(it)}` : it.name;
        return name;
      };
      const sub = (c: FitCandidate): string => `${c.note === 'finish' ? `${runtime(c.minutes)} left` : runtime(c.minutes)} · ends ${clock(new Date(now.getTime() + c.minutes * 60_000)).replace(' ', '')}`;
      const art = (c: FitCandidate, wide: boolean): string | undefined => (wide ? thumbUrl(c.item as MediaItem, 720) : posterUrl(c.item as MediaItem, 200));
      return html`${tileHead('short', 'timer', 'Short on time', { count: `done by ${clock(new Date(now.getTime() + budget * 60_000))}` })}
        ${seg}
        ${f ? html`<a class="shf ph" ${ph((f.item as MediaItem).id, label(f))} href="#${playPath(f.item)}" aria-label="Play ${label(f)}. ${sub(f)}">
          ${img(art(f, true))}
          <span class="shf-t"><span class="pill">Best fit${budget - f.minutes > 0 ? ` · ${budget - f.minutes} min spare` : ''}</span><b>${label(f)}</b><small>${sub(f)}</small>
          <small class="why">${f.note === 'finish' ? 'You are already part-way through. Finish it.' : f.note === 'next' ? 'The next episode, ready to go.' : whyFor(f.item as Title)}</small></span>
          <span class="pl">${icon('play')}</span></a>` : quiet(`Nothing in the library runs under ${budget} minutes. Try a longer time.`)}
        <div class="shortl">${rest.map(c => html`<a class="row2" href="#${playPath(c.item)}" aria-label="Play ${label(c)}. ${sub(c)}">
          <span class="ph" ${ph((c.item as MediaItem).id, label(c))}>${img(art(c, false))}</span>
          <span class="w"><b>${label(c)}</b><small>${sub(c)}${c.note === 'finish' ? ' · finish it' : ''}</small></span><span class="go">${icon('play')}</span></a>`)}</div>`;
    }
  },
};

/* ── On TV this week ── */
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const tvTile: TileDef = {
  id: 'tv', tab: 'explore', title: 'On TV this week', icon: 'cal', place: [6, 14, 7, 5], minH: 0,
  mount(host, ctx) {
    const head = tileHead('tv', 'cal', 'On TV this week');
    let week: Week;
    let sel = 0;
    loadInto<Week>(host, ctx, {
      head,
      skeleton: skRows(3),
      padCls: 'tv',
      async fetch() {
        // Jellyfin's /Shows/Upcoming only knows shows you follow; when it has nothing, show what arrived this week instead.
        const upcoming = await ctx.data.upcoming().catch(() => [] as Episode[]);
        const hasWeek = buildWeek(upcoming, [], ctx.now().getTime()).mode === 'upcoming';
        const recent = hasWeek ? [] : await ctx.data.recentEpisodes();
        week = buildWeek(upcoming, recent, ctx.now().getTime());
        sel = firstBusyDay(week, ctx.now().getTime());
        return week;
      },
      render: w => paint(w),
      after(el, w) {
        const ac = new AbortController();
        el.addEventListener('click', e => {
          const b = (e.target as Element).closest<HTMLElement>('[data-day]');
          if (!b) return;
          sel = Number(b.dataset.day);
          const wrap = el.querySelector('.pad') as HTMLElement;
          wrap.innerHTML = paint(w).value;
          wrap.querySelector<HTMLElement>(`.day[data-day="${sel}"]`)?.focus({ preventScroll: true });
        }, { signal: ac.signal });
        return () => ac.abort();
      },
    });

    function paint(w: Week): SafeHtml {
      const now = ctx.now();
      const today = startOfDay(now.getTime());
      const aired = w.mode === 'aired';
      const title = aired ? 'Aired this week' : 'On TV this week';
      const day = w.days[sel] ?? (w.days[0] as Week['days'][number]);
      const dd = new Date(day.day);
      const dayName = (d: Date): string => DAY_LONG[d.getDay()] as string;
      const others = w.days.map((d, i) => ({ d, i, groups: groupByShow(d.episodes) })).filter(x => x.i !== sel && x.d.episodes.length);

      /** One episode, in full: still, title, synopsis, status, Play. */
      const single = (e: Episode, date: Date): SafeHtml => {
        const when = aired ? html`${icon('check')}Added ${dayName(new Date(e.added ?? e.premiered ?? date.getTime()))}`
          : e.missing ? html`${icon('clock')}Not here yet · airs ${dayName(date)}` : html`${icon('check')}Arrived and ready`;
        return html`<div class="tvi">
        <a class="still ph" ${ph(e.seriesId, e.seriesName)} href="#${detailsPath(e)}" aria-label="${e.seriesName}, ${epLabel(e)}${e.name ? `, ${e.name}` : ''}. Details">${img(thumbUrl(e, 360))}${!e.missing ? html`<span class="pl" aria-hidden="true">${icon('play')}</span>` : ''}</a>
        <div class="w">
          <p class="t1"><b>${e.seriesName}</b>${e.episode === 1 ? html`<span class="tg premiere">${e.season === 1 ? 'Premiere' : 'New season'}</span>` : ''}</p>
          <p class="t2"><em>${epLabel(e)}</em>${e.name ? ` · ${e.name}` : ''}</p>
          ${e.overview ? html`<p class="syn">${e.overview}</p>` : ''}
          <p class="t3">${when}</p>
        </div>
        ${!e.missing ? html`<a class="minibtn go" href="#${playPath(e)}" aria-label="Play ${e.seriesName} ${epLabel(e)}">${icon('play')}Play</a>` : ''}
      </div>`;
      };
      /** A show with several episodes that day: ONE row ("Prehistoric Planet · 5 new episodes"), one Play to the next unwatched. */
      const grouped = (g: ShowGroup, date: Date): SafeHtml => {
        const n = g.episodes.length;
        const ready = g.episodes.filter(e => !e.missing).length;
        const first = g.playable ?? (g.episodes[0] as Episode);
        const when = aired ? html`${icon('check')}Added ${dayName(new Date(first.added ?? first.premiered ?? date.getTime()))}`
          : g.allMissing ? html`${icon('clock')}Not here yet · airs ${dayName(date)}`
            : ready === n ? html`${icon('check')}All arrived and ready` : html`${icon('clock')}${ready} ready, ${n - ready} airs ${dayName(date)}`;
        return html`<div class="tvi grp">
        <a class="still ph" ${ph(g.seriesId, g.seriesName)} href="#/title/${encodeURIComponent(g.seriesId)}" aria-label="${g.seriesName}, ${n} new episodes, ${g.range}. Details">${img(thumbUrl(first, 360))}${g.playable ? html`<span class="pl" aria-hidden="true">${icon('play')}</span>` : ''}</a>
        <div class="w">
          <p class="t1"><b>${g.seriesName}</b></p>
          <p class="t2"><em>${n} new episodes</em> · ${g.range}</p>
          <p class="t3">${when}</p>
        </div>
        ${g.playable ? html`<a class="minibtn go" href="#${playPath(g.playable)}" aria-label="Play ${g.seriesName} ${epLabel(g.playable)}">${icon('play')}Play ${epLabel(g.playable)}</a>` : ''}
      </div>`;
      };
      const rows = (groups: ShowGroup[], date: Date): SafeHtml[] => groups.map(g => (g.episodes.length === 1 ? single(g.episodes[0] as Episode, date) : grouped(g, date)));

      // a quiet day is not an empty panel: it shows the closest busy day underneath
      const groups = groupByShow(day.episodes);
      const near = day.episodes.length ? null
        : (aired ? [...others].reverse().find(x => x.i < sel) ?? others.find(x => x.i > sel) : others.find(x => x.i > sel) ?? [...others].reverse().find(x => x.i < sel)) ?? null;
      const nearDate = near ? new Date(near.d.day) : null;
      return html`${tileHead('tv', 'cal', title, { count: `${w.total} ${aired ? 'arrived' : 'new episode' + (w.total === 1 ? '' : 's')}` })}
        <div class="days" role="group" aria-label="Pick a day">${w.days.map((d, i) => {
    const dt = new Date(d.day);
    const isToday = d.day === today;
    const c = d.episodes.length;
    const shows = new Set(d.episodes.map(e => e.seriesId)).size;
    return html`<button type="button" class="day ${c ? 'has' : ''} ${isToday ? 'today' : ''}" data-day="${i}" aria-pressed="${String(i === sel)}" aria-label="${isToday ? 'Today, ' : ''}${DAY_LONG[dt.getDay()]} ${dt.getDate()}${c ? `, ${c} ${aired ? 'arrived' : 'new'} episode${c > 1 ? 's' : ''}` : ', nothing new'}"><span>${isToday ? 'Today' : DAY_SHORT[dt.getDay()]}</span><b>${dt.getDate()}</b><i class="pips" aria-hidden="true">${raw('<s></s>'.repeat(Math.min(shows, 3)))}</i></button>`;
  })}</div>
        <div class="tvb"><div class="tvday ${day.episodes.length <= 2 ? 'roomy' : ''}">
          <p class="tvh"><b>${day.day === today ? 'Today' : DAY_LONG[dd.getDay()]}</b> · ${dd.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}${day.episodes.length ? html`<span>${day.episodes.length} ${aired ? 'arrived' : 'new'}</span>` : ''}</p>
          ${day.episodes.length ? rows(groups, dd) : html`<p class="quiet">${nutbot(34, 'look')}<span>Nothing new that day. A good night for a film.</span></p>`}
          ${near && nearDate ? html`<p class="tvh later"><b>${aired ? 'Latest' : 'Next'}</b> · ${dayName(nearDate)} ${nearDate.getDate()}</p>${rows(near.groups, nearDate)}` : ''}
        </div>
        ${others.length ? html`<div class="tvweek"><p class="tvh"><b>${aired ? 'Earlier this week' : 'Rest of the week'}</b></p>
          <ul>${others.map(({ d, i, groups: gs }) => { const dt = new Date(d.day); return html`<li><button type="button" class="wk" data-day="${i}" aria-label="Show ${DAY_LONG[dt.getDay()]}: ${gs.map(g => g.seriesName).join(', ')}">
            <span class="wd">${DAY_SHORT[dt.getDay()]}<b>${dt.getDate()}</b></span><span class="wn">${gs.slice(0, 2).map(g => html`<span>${g.seriesName}</span>`)}</span><span class="wc">${d.episodes.length}</span></button></li>`; })}</ul></div>` : ''}
        </div>`;
    }
  },
};

/* ── Because you watched ── */
export const becauseTile: TileDef = {
  id: 'because', tab: 'explore', watched: 'explore', title: 'Because you watched', icon: 'eye', place: [1, 19, 12, 4], minH: 0,
  mount(host, ctx) {
    interface D { seeds: Title[]; sel: string; list: Title[] }
    let seedKey = '';
    loadInto<D>(host, ctx, {
      head: tileHead('because', 'eye', 'Because you watched'),
      skeleton: skPosters(7),
      padCls: 'sx',
      async fetch() {
        const seeds = (await ctx.data.watched().catch(() => [] as Title[])).slice(0, 4);
        if (!seeds.length) return { seeds, sel: '', list: (await ctx.data.unplayedMovies()).slice(0, 12) };
        seedKey = seedKey || (seeds[0] as Title).id;
        return { seeds, sel: seedKey, list: seenFilter(await ctx.data.similar(seedKey)) };
      },
      render: d => paint(d),
      after(el) {
        const ac = new AbortController();
        el.addEventListener('click', async e => {
          const b = (e.target as Element).closest<HTMLElement>('[data-pick]');
          if (!b?.dataset.pick) return;
          seedKey = b.dataset.pick;
          const seeds = (await ctx.data.watched()).slice(0, 4);
          const list = seenFilter(await ctx.data.similar(seedKey).catch(() => [] as Title[]));
          if (ctx.signal.aborted) return;
          const wrap = el.querySelector('.pad') as HTMLElement;
          wrap.innerHTML = paint({ seeds, sel: seedKey, list }).value;
          wrap.querySelector<HTMLElement>(`[data-pick="${seedKey}"]`)?.focus({ preventScroll: true });
        }, { signal: ac.signal });
        radioKeys(el, '[data-pick]', ac.signal);
        return () => ac.abort();
      },
    });
    function paint(d: D): SafeHtml {
      if (!d.seeds.length) {
        return html`${tileHead('because', 'eye', 'Top rated here', { count: 'Watch something and this turns personal' })}${d.list.length ? posterStrip(d.list) : quiet('Nothing to suggest yet. Watch something and I will line up more like it.')}`;
      }
      const seed = d.seeds.find(s => s.id === d.sel) ?? (d.seeds[0] as Title);
      return html`${tileHead('because', 'eye', `Because you watched ${seed.name}`, { arrows: d.list.length > 5 })}
        ${d.seeds.length > 1 ? chips('Watched recently', d.seeds.map(s => ({ key: s.id, label: s.name })), seed.id) : ''}
        ${d.list.length ? posterStrip(d.list, t => `Like ${seed.name}${t.genres[0] ? `, also ${t.genres[0].toLowerCase()}` : ''}`) : quiet(`Nothing else here is much like ${seed.name} yet.`)}`;
    }
  },
};

/* ── Genre rows ── */
export const genresTile: TileDef = {
  id: 'genres', tab: 'explore', watched: 'explore', title: 'Top in a genre', icon: 'layers', place: [1, 23, 12, 4], minH: 0,
  mount(host, ctx) {
    interface D { genres: string[]; sel: string; list: Title[] }
    let sel = '';
    loadInto<D>(host, ctx, {
      head: tileHead('genres', 'layers', 'Top in a genre'),
      skeleton: skPosters(7),
      padCls: 'sx',
      async fetch() {
        // genres you lean towards: most common among your picks and what you watched, padded with the usual suspects
        const [sugg, watched] = await Promise.all([ctx.data.suggestions().catch(() => [] as Title[]), ctx.data.watched().catch(() => [] as Title[])]);
        const count = new Map<string, number>();
        for (const t of [...sugg, ...watched]) for (const g of t.genres) count.set(g, (count.get(g) ?? 0) + 1);
        const genres = [...count.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]).slice(0, 5);
        for (const g of ['Comedy', 'Action', 'Drama', 'Adventure', 'Animation']) if (genres.length < 5 && !genres.includes(g)) genres.push(g);
        sel = sel || (genres[0] as string);
        return { genres, sel, list: seenFilter(await ctx.data.genreTop(sel, kindArg())) };
      },
      render: d => paint(d),
      after(el, d0) {
        const ac = new AbortController();
        el.addEventListener('click', async e => {
          const kb = (e.target as Element).closest<HTMLElement>('[data-kind]');
          const b = (e.target as Element).closest<HTMLElement>('[data-pick]');
          if (kb?.dataset.kind) store.set('explore.kind', kb.dataset.kind);
          else if (b?.dataset.pick) sel = b.dataset.pick;
          else return;
          const list = seenFilter(await ctx.data.genreTop(sel, kindArg()).catch(() => [] as Title[]));
          if (ctx.signal.aborted) return;
          const wrap = el.querySelector('.pad') as HTMLElement;
          wrap.innerHTML = paint({ genres: d0.genres, sel, list }).value;
          wrap.querySelector<HTMLElement>(kb ? `[data-kind="${getKind()}"]` : `[data-pick="${CSS.escape(sel)}"]`)?.focus({ preventScroll: true });
        }, { signal: ac.signal });
        radioKeys(el, '[data-pick]', ac.signal);
        radioKeys(el, '[data-kind]', ac.signal);
        return () => ac.abort();
      },
    });
    function paint(d: D): SafeHtml {
      return html`${tileHead('genres', 'layers', `Best of ${d.sel.toLowerCase()}`, { count: d.list.length ? `${d.list.length} titles, best rated first` : '', arrows: d.list.length > 5 })}
        <div class="moodrow">${chips('Genre', d.genres.map(g => ({ key: g, label: g })), d.sel)}${kindSeg()}</div>
        ${d.list.length ? posterStrip(d.list.sort((a, b) => Number(a.played) - Number(b.played) || (b.rating ?? 0) - (a.rating ?? 0)), t => (isWatchedFilm(t) && getWatchedMode('explore') === 'keep' ? 'You have seen this one' : t.rating ? `Rated ${t.rating.toFixed(1)}` : '')) : quiet(`Nothing under ${d.sel} yet.`)}`;
    }
  },
};

