/** Episodes that exist but are not in the library. Pure: what is here and what the show has, in; the gaps, out. */
import type { Episode } from '../../api/types';

/** An episode as TMDB (through Seerr) lists it. */
export interface KnownEpisode { episode: number; name: string; overview?: string; airDate?: string; stillPath?: string }
export interface Gap extends KnownEpisode { season: number; aired: boolean }

const span = (e: Episode): number[] => Array.from({ length: Math.max(1, (e.episodeEnd ?? e.episode) - e.episode + 1) }, (_, i) => e.episode + i);

/**
 * The season's missing episodes, in order. `known` = TMDB's list, or null when Seerr cannot say, in which case only the
 * holes BETWEEN the episodes that are here count. `today` = "2026-12-12". Specials are left alone: TMDB lists dozens of
 * extras nobody expects to have.
 */
export function findGaps(season: number, inSeason: readonly Episode[], known: readonly KnownEpisode[] | null, today: string): Gap[] {
  if (season === 0) return [];
  const here = new Set(inSeason.filter(e => !e.missing).flatMap(span));
  // Jellyfin's own "virtual" episodes, when the server lists them
  const virtual = new Map(inSeason.filter(e => e.missing && !here.has(e.episode)).map(e => [e.episode, e]));
  // a show numbered differently on TMDB (1..25 there, 26..50 here) would read as entirely missing: do not believe it
  const agrees = !!known && [...here].filter(n => known.some(k => k.episode === n)).length * 2 >= here.size;
  const list = new Map<number, KnownEpisode>();
  if (agrees) for (const k of known as readonly KnownEpisode[]) list.set(k.episode, k);
  else if (here.size) for (let n = Math.min(...here) + 1; n < Math.max(...here); n++) list.set(n, { episode: n, name: `Episode ${n}`, airDate: today });
  for (const [n, e] of virtual) if (!list.has(n)) list.set(n, { episode: n, name: e.name, overview: e.overview, airDate: e.premiered?.slice(0, 10) });
  return [...list.values()]
    .filter(k => !here.has(k.episode))
    .sort((a, b) => a.episode - b.episode)
    .map(k => ({ ...k, season, aired: !!k.airDate && k.airDate <= today }));
}
