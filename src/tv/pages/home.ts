/**
 * TV Home. The hero up top follows focus; rows below. The first rows (Continue watching, Next up, new films and
 * shows) come with the page; the rest fill their places a moment later so the screen is never kept waiting:
 * On TV this week (helper), On the way (your Seerr requests), Because you watched, Finish a collection,
 * three mood rows that change by the day, Picked for you, Leaving soon.
 */
import { imageUrl } from '../../api';
import type { CollectionProgress, MediaItem, Title } from '../../api/types';
import { esc, html, raw, type SafeHtml } from '../../lib/html';
import { calendarToEpisodes } from '../../pages/home/calendar';
import { MOODS, moodPicks, type Mood } from '../../pages/home/nutbot/moods';
import type { Page, PageContext } from '../../pages/types';
import { myRequests } from '../../state/openRequests';
import { requestCard, seerrHero, seerrKey, withFacts } from '../seerr';
import { followFocus, posterCard, quiet, row, wideCard } from '../ui';

/** Three moods for today: "Something short" always, two more that change every day. */
export function moodsOfTheDay(day: number, pool: readonly Mood[] = MOODS): Mood[] {
  const rest = pool.filter(m => m.key !== 'short');
  const a = rest[day % rest.length] as Mood;
  const b = rest[(day + Math.ceil(rest.length / 2)) % rest.length] as Mood;
  const short = pool.find(m => m.key === 'short');
  return [a, b, ...(short ? [short] : [])].filter((m, i, l) => l.indexOf(m) === i);
}

/** "Today", "Tomorrow", "Friday". */
export function dayWord(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const start = (x: Date): number => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(d) - start(now)) / 864e5);
  return diff <= 0 ? 'Today' : diff === 1 ? 'Tomorrow' : d.toLocaleDateString('en-GB', { weekday: 'long' });
}

function collectionCard(c: CollectionProgress): SafeHtml {
  const src = c.imageTags.primary ? imageUrl(c.id, 'Primary', { maxWidth: 360, tag: c.imageTags.primary }) : '';
  const next = c.items.find(i => i.id === c.nextId);
  return html`<a class="tv-card poster" href="#/title/${c.nextId ?? c.id}" data-id="c:${c.id}" aria-label="${c.name}, ${c.seen} of ${c.total} seen${next ? `, next ${next.name}` : ''}">
    <span class="tv-art">${src ? raw(`<img src="${esc(src)}" alt="" loading="lazy" decoding="async">`) : ''}<span class="tv-ph">${c.name}</span>
      <i class="tv-prog"><b style="width:${Math.max(3, Math.round((c.seen / Math.max(1, c.total)) * 100))}%"></b></i></span>
    <span class="tv-cap"><small>${c.seen} of ${c.total} seen</small></span>
  </a>`;
}

const page: Page = {
  title: 'Home',
  async render(ctx: PageContext) {
    const b = ctx.backend;
    ctx.shell.setAmbient(null);
    const [resume, next, films, shows] = await Promise.all([
      b.resume(16).catch(() => []), b.nextUp(16).catch(() => []),
      b.latest({ kind: 'movie', limit: 20 }).catch(() => []), b.latest({ kind: 'series', limit: 20 }).catch(() => []),
    ]);
    const items = new Map<string, MediaItem>();
    const extra = new Map<string, SafeHtml>();
    for (const m of [...resume, ...next, ...films, ...shows]) items.set(m.id, m);
    const resumeIds = new Set(resume.map(m => m.id));
    const nextOnly = next.filter(e => !resumeIds.has(e.id));
    let first = true;
    const f = (): boolean => { const v = first; first = false; return v; };

    const el = document.createElement('div');
    el.className = 'tv-page tv-home';
    const slot = (id: string): SafeHtml => html`<div data-slot="${id}"></div>`;
    el.innerHTML = html`<div class="tv-hero" id="tvhero" aria-live="polite"></div>
      <div class="tv-rows" data-vscroll data-anchor="0">
        ${row('Continue watching', resume.map(m => wideCard(m, { first: f() })), 'wide')}
        ${row('Next up', nextOnly.map(m => wideCard(m, { first: f() })), 'wide')}
        ${slot('ontv')}
        ${row('New films', films.map(t => posterCard(t, f())))}
        ${row('New shows', shows.map(t => posterCard(t, f())))}
        ${slot('onway')}${slot('because')}${slot('sets')}${slot('mood0')}${slot('mood1')}${slot('mood2')}${slot('picks')}${slot('leaving')}
        ${items.size ? '' : quiet('Nothing here yet. Add some films or shows to the library.')}
      </div>`.value;
    ctx.onDispose(followFocus(el, el.querySelector('#tvhero') as HTMLElement, items, extra));
    const fill = (id: string, markup: SafeHtml, add: MediaItem[] = []): void => {
      if (ctx.signal.aborted) return;
      for (const m of add) items.set(m.id, m);
      const s = el.querySelector<HTMLElement>(`[data-slot="${id}"]`);
      if (s) s.outerHTML = markup.value || '<div></div>';
    };

    // ── the rest, as it arrives ──
    void b.helper.calendar(7).then(list => {
      const eps = calendarToEpisodes(list).filter(e => e.seriesId);
      fill('ontv', row('On TV this week', eps.map(e => wideCard(e, { href: `#/title/${e.seriesId}`, sub: `${dayWord(e.premiered ?? '')} · S${e.season} E${e.episode}${e.missing ? ' · coming' : ''}` })), 'wide'), eps);
    }).catch(() => fill('ontv', raw('')));

    void myRequests(b).then(async list => {
      const open = list.filter(r => r.state !== 'available' && r.state !== 'declined').slice(0, 16);
      const done = await withFacts(b, open, ctx.signal);
      for (const { r, s } of done) extra.set(seerrKey(r), seerrHero({ ...r, title: r.title || 'Request' }, s.short));
      fill('onway', row('On the way', done.map(({ r, s }) => requestCard(r, s))));
    }).catch(() => fill('onway', raw('')));

    void b.items({ played: true, sort: 'played', descending: true, limit: 1 }, ctx.signal).then(async seen => {
      const seed = seen.items[0];
      if (!seed) { fill('because', raw('')); return; }
      const like = await b.similar(seed.id, 16).catch(() => [] as Title[]);
      fill('because', row(`Because you watched ${seed.name}`, like.map(t => posterCard(t))), like);
    }).catch(() => fill('because', raw('')));

    void b.boxsets(16).then(sets => {
      const going = sets.filter(c => c.seen > 0 && c.seen < c.total);
      for (const c of going) {
        const nx = c.items.find(i => i.id === c.nextId);
        extra.set(`c:${c.id}`, html`<h1 class="tv-htitle">${c.name}</h1><p class="tv-meta">${c.seen} of ${c.total} seen${nx ? ` · next: ${nx.name}${nx.year ? ` (${nx.year})` : ''}` : ''}</p><p class="tv-over">${c.items.map(i => i.name).join(' · ')}</p>`);
      }
      fill('sets', row('Finish a collection', going.map(collectionCard)));
    }).catch(() => fill('sets', raw('')));

    void b.items({ kind: 'movie', sort: 'rating', descending: true, limit: 500 }, ctx.signal).then(lib => {
      const day = Math.floor(Date.now() / 864e5);
      moodsOfTheDay(day).forEach((m, i) => {
        const picks = moodPicks(lib.items, m, 16);
        fill(`mood${i}`, row(m.ask, picks.map(t => posterCard(t))), picks);
      });
    }).catch(() => { for (const i of [0, 1, 2]) fill(`mood${i}`, raw('')); });

    void b.suggestions(20).then(picks => fill('picks', row('Picked for you', picks.map(t => posterCard(t))), picks)).catch(() => fill('picks', raw('')));

    void b.leavingSoon().then(list => {
      const ts = list.map(l => ({ id: l.id, name: l.name, kind: l.kind, imageTags: l.imageTags } as unknown as Title));
      for (const l of list) extra.set(l.id, html`<h1 class="tv-htitle">${l.name}</h1><p class="tv-meta">Leaves ${dayWord(l.leavesOn)} · ${l.reason}</p>`);
      fill('leaving', row('Leaving soon', ts.map(t => posterCard(t))));
    }).catch(() => fill('leaving', raw('')));

    return el;
  },
};
export default page;
