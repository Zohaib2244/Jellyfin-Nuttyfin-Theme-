/**
 * "Download this missing episode" (owner only). Seerr can only request whole seasons and refuses a season that is partly
 * in the library, so this asks Sonarr directly: monitor exactly those episodes and search for them. Nothing is deleted,
 * and Sonarr's own quality rules decide what is grabbed.
 */
import { findArr } from '../delete/clients.ts';
import { clean, HttpError, json, upstreamJson, type Ctx, type Res } from '../core.ts';
import { getItem } from '../jellyfin.ts';

interface SonarrEpisode { id: number; seasonNumber: number; episodeNumber: number; hasFile?: boolean; airDateUtc?: string; title?: string }
const MAX = 60;

export async function searchEpisodes(ctx: Ctx): Promise<Res> {
  const b = (ctx.body ?? {}) as { jellyfinId?: unknown; season?: unknown; episodes?: unknown };
  const season = b.season;
  const wanted = Array.isArray(b.episodes) ? b.episodes.filter((n): n is number => Number.isInteger(n) && (n as number) > 0) : [];
  if (typeof b.jellyfinId !== 'string' || !Number.isInteger(season) || (season as number) < 0 || !wanted.length || wanted.length > MAX) {
    throw new HttpError(400, 'bad-request', 'Say which show, season and episodes');
  }
  if (!ctx.cfg.sonarrKey) throw new HttpError(503, 'sonarr-off', 'Sonarr is not connected to the helper');
  const item = await getItem(ctx, b.jellyfinId);
  if (item.Type !== 'Series') throw new HttpError(400, 'unsupported', 'That is not a show');
  const show = await findArr(ctx, item);
  if (!show) throw new HttpError(404, 'not-in-sonarr', 'This show is not in Sonarr');

  const sonarr = `${ctx.cfg.sonarrUrl}/api/v3`;
  const headers = { 'X-Api-Key': ctx.cfg.sonarrKey, 'Content-Type': 'application/json' };
  const all = await upstreamJson<SonarrEpisode[]>(ctx.deps, 'sonarr', `${sonarr}/episode?seriesId=${show.id}`, { headers });
  const now = ctx.deps.now();
  const picks = all.filter(e => e.seasonNumber === season && wanted.includes(e.episodeNumber) && !e.hasFile && !!e.airDateUtc && Date.parse(e.airDateUtc) <= now);
  if (!picks.length) {
    const have = all.some(e => e.seasonNumber === season && wanted.includes(e.episodeNumber) && e.hasFile);
    throw new HttpError(409, 'nothing-to-search', have ? 'Sonarr already has it. Scan the library in Jellyfin.' : 'Sonarr does not list that episode as aired');
  }
  const episodeIds = picks.map(e => e.id);
  await upstreamJson<unknown>(ctx.deps, 'sonarr', `${sonarr}/episode/monitor`, { method: 'PUT', headers, body: JSON.stringify({ episodeIds, monitored: true }) });
  await upstreamJson<unknown>(ctx.deps, 'sonarr', `${sonarr}/command`, { method: 'POST', headers, body: JSON.stringify({ name: 'EpisodeSearch', episodeIds }) });
  console.log(`helper: episode search for "${clean(show.title, 80)}" season ${season}: ${picks.map(e => e.episodeNumber).join(',')}`);
  return json(200, { searching: picks.length, episodes: picks.map(e => e.episodeNumber) });
}
