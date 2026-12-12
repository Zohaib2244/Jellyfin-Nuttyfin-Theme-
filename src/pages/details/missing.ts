/**
 * The show page's missing episodes: which there are, and how to get them. Seerr can only be asked for WHOLE seasons (and
 * refuses one that is partly here), so single episodes go to Sonarr through the helper for the owner, and become a
 * "this is missing" report from everyone else.
 */
import type { Backend } from '../../api/backend';
import type { EpisodeDownload, SeasonInfo } from '../../api/desk-types';
import { tmdbImage } from '../../api';
import type { Episode, RequestState, Title } from '../../api/types';
import { downloadWords, type DownloadWords } from './downloads';
import { findGaps, type Gap } from './gaps';
import type { SeasonGroup } from './target';

export interface BrowserSeason extends SeasonGroup {
  /** aired episodes that are not here and that nothing is fetching */
  missing: number;
  /** not here yet, but on the way */
  coming: number;
  /** in the downloader, but not moving */
  stuck: number;
  /** nothing of this season is in the library */
  absent: boolean;
  /** what has been asked for, for an absent season */
  requested?: RequestState;
}

export type GetAction = 'season' | 'one' | 'all' | 'tell';
export interface GetButton { action: GetAction; label: string; done?: boolean; quiet?: boolean }
export interface GetPanel { buttons: GetButton[]; note: string }

export interface Missing {
  /** the library's seasons, with missing episodes slotted in and absent seasons added */
  seasons(library: readonly SeasonGroup[]): BrowserSeason[];
  /** find out what a season should contain (once); resolves true when something changed */
  load(season: number): Promise<boolean>;
  /** this missing episode is in the downloader: what it is doing */
  download(e: Episode): DownloadWords | undefined;
  /** something of this season is in the downloader, so it is worth asking again */
  active(season: number): boolean;
  /** ask the downloader again; resolves true when something changed */
  refresh(season: number): Promise<boolean>;
  still(e: Episode): string | undefined;
  panel(e: Episode): GetPanel;
  run(action: GetAction, e: Episode): Promise<void>;
}

const GAP = 'gap:';
export const isGap = (e: Pick<Episode, 'id'>): boolean => e.id.startsWith(GAP);
const localDay = (d = new Date()): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function createMissing(o: { backend: Backend; show: Title; owner: boolean; library: () => readonly SeasonGroup[]; signal?: AbortSignal }): Missing {
  const tmdbId = Number(o.show.providerIds?.Tmdb) || 0;
  const found = new Map<number, Gap[]>();
  const stills = new Map<string, string>();
  const loading = new Map<number, Promise<boolean>>();
  let listed: SeasonInfo[] = [];
  let listing: Promise<void> | null = null;
  let canSearch = false;
  /** what the person has asked for in this visit, so buttons do not offer it again */
  const asked = new Set<string>();
  const notes = new Map<string, string>();
  const downloads = new Map<number, Map<number, EpisodeDownload>>();
  const inQueue = (season: number, episode: number): EpisodeDownload | undefined => downloads.get(season)?.get(episode);

  async function ask(season: number): Promise<boolean> {
    if (!(found.get(season) ?? []).length) return false;
    const list = await o.backend.helper.episodeStatus(o.show.id, season, o.signal).catch(() => null);
    if (!list) return false;
    const wanted = new Set((found.get(season) ?? []).map(g => g.episode));
    const next = list.filter(d => wanted.has(d.episode));
    const changed = JSON.stringify(next) !== JSON.stringify([...(downloads.get(season)?.values() ?? [])]);
    downloads.set(season, new Map(next.map(d => [d.episode, d])));
    return changed;
  }

  async function about(): Promise<void> {
    const [detail, health] = await Promise.all([
      tmdbId ? o.backend.seerr.detail('tv', tmdbId, o.signal).catch(() => null) : null,
      o.owner ? o.backend.helper.health().catch(() => null) : null,
    ]);
    listed = detail?.seasons ?? [];
    canSearch = !!health?.features.episodeSearch;
  }

  const gapEpisode = (g: Gap): Episode => {
    const id = `${GAP}${g.season}:${g.episode}`;
    const art = tmdbImage(g.stillPath, 'w500');
    if (art) stills.set(id, art);
    // an episode that is not here has no file, pictures or watched state: only what the browser shows
    return { id, kind: 'episode', name: g.name, overview: g.overview, season: g.season, episode: g.episode, premiered: g.airDate, missing: true, played: false, imageTags: {}, seriesId: o.show.id, seriesName: o.show.name } as unknown as Episode;
  };

  const info = (n: number): SeasonInfo | undefined => listed.find(s => s.number === n);

  return {
    seasons(library) {
      const numbers = new Set(library.map(g => g.number));
      // whole seasons the show has aired and the library lacks
      for (const s of listed) if (s.number > 0 && s.episodes > 0 && s.airDate && s.airDate <= localDay()) numbers.add(s.number);
      return [...numbers].sort((a, b) => (a === 0 ? 1 : b === 0 ? -1 : a - b)).map(n => {
        const g = library.find(x => x.number === n);
        const here = (g?.eps ?? []).filter(e => !e.missing);
        const gaps = found.get(n) ?? [];
        const eps = [...here, ...gaps.map(gapEpisode)].sort((a, b) => a.episode - b.episode);
        const queued = gaps.map(x => inQueue(n, x.episode)).filter(d => d !== undefined).map(d => downloadWords(d, o.owner).kind);
        const coming = queued.filter(k => k === 'coming').length;
        const stuck = queued.length - coming;
        return { number: n, eps, watched: here.filter(e => e.played).length, missing: gaps.filter(x => x.aired && !inQueue(n, x.episode)).length, coming, stuck, absent: here.length === 0, requested: info(n)?.state };
      });
    },

    load(season) {
      let p = loading.get(season);
      if (!p) {
        p = (async () => {
          await (listing ??= about());
          const known = tmdbId ? await o.backend.seerr.seasonEpisodes(tmdbId, season, o.signal).catch(() => null) : null;
          found.set(season, findGaps(season, o.library().find(g => g.number === season)?.eps ?? [], known, localDay()));
          await ask(season);
          return true;
        })();
        loading.set(season, p);
      }
      return p;
    },

    still: e => stills.get(e.id),
    download(e) {
      const d = isGap(e) || e.missing ? inQueue(e.season, e.episode) : undefined;
      return d && downloadWords(d, o.owner);
    },
    active: season => !!downloads.get(season)?.size,
    refresh: ask,

    panel(e) {
      const queued = inQueue(e.season, e.episode);
      const open = (g: Gap): boolean => g.aired && !asked.has(`${g.season}:${g.episode}`) && !inQueue(g.season, g.episode);
      if (queued) {
        const left = (found.get(e.season) ?? []).filter(open);
        const more: GetButton[] = o.owner && canSearch && left.length && o.library().some(g => g.number === e.season && g.eps.some(x => !x.missing))
          ? [{ action: 'all', label: `Download ${left.length} more missing`, quiet: true }] : [];
        return { buttons: more, note: downloadWords(queued, o.owner).note };
      }
      if (!e.premiered || e.premiered.slice(0, 10) > localDay()) return { buttons: [], note: 'It has not aired yet.' };
      const gaps = (found.get(e.season) ?? []).filter(x => x.aired);
      const whole = !o.library().some(g => g.number === e.season && g.eps.some(x => !x.missing));
      const note = notes.get(e.id) ?? notes.get(`s${e.season}`) ?? '';
      if (whole && tmdbId) {
        const state = info(e.season)?.state;
        const done = asked.has(`s${e.season}`) || (!!state && state !== 'declined');
        return { buttons: [{ action: 'season', label: done ? (state === 'downloading' ? 'Downloading' : 'Season requested') : `Request season ${e.season}`, done }], note };
      }
      if (o.owner && canSearch) {
        const left = gaps.filter(open);
        const one = asked.has(`${e.season}:${e.episode}`);
        const buttons: GetButton[] = [{ action: 'one', label: one ? 'Sonarr is looking' : 'Download this episode', done: one }];
        if (left.length > (one ? 0 : 1)) buttons.push({ action: 'all', label: `Download all ${left.length} missing` });
        return { buttons, note };
      }
      if (o.owner) return { buttons: [], note: note || 'Single episodes need the Nuttyfin helper with Sonarr connected.' };
      const told = asked.has(`tell:${e.season}:${e.episode}`);
      return { buttons: tmdbId ? [{ action: 'tell', label: told ? 'The owner has been told' : 'Ask the owner for it', done: told }] : [], note };
    },

    async run(action, e) {
      const key = `${e.season}:${e.episode}`;
      notes.delete(e.id); notes.delete(`s${e.season}`);
      try {
        if (action === 'season') {
          await o.backend.seerr.request({ mediaType: 'tv', tmdbId, seasons: [e.season] });
          asked.add(`s${e.season}`);
          notes.set(`s${e.season}`, `Season ${e.season} is requested. It shows up here once it has downloaded.`);
        } else if (action === 'tell') {
          const ok = await o.backend.seerr.reportIssue({ mediaType: 'tv', tmdbId, kind: 'other', message: `Season ${e.season} episode ${e.episode} "${e.name}" is missing from the library.` });
          if (!ok) throw new Error('The report could not be sent. Try again in a moment.');
          asked.add(`tell:${key}`);
        } else {
          const want = action === 'one' ? [e.episode] : (found.get(e.season) ?? []).filter(g => g.aired && !asked.has(`${g.season}:${g.episode}`) && !inQueue(g.season, g.episode)).map(g => g.episode);
          const r = await o.backend.helper.searchEpisodes({ jellyfinId: o.show.id, season: e.season, episodes: want });
          if (!r.ok) throw new Error(r.message);
          for (const n of r.episodes) asked.add(`${e.season}:${n}`);
          await ask(e.season);
          notes.set(e.id, `Sonarr is searching for ${r.episodes.length === 1 ? 'this episode' : `${r.episodes.length} episodes`}. It can take a while to arrive.`);
        }
      } catch (err) {
        notes.set(e.id, err instanceof Error && err.message ? err.message : 'That did not work. Try again in a moment.');
      }
    },
  };
}
