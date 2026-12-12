/**
 * Missing episodes. GET /episodes/status (anyone who can see the show): where each one stands in Sonarr's queue, so the
 * app can say "downloading" or "stalled" instead of just "missing". Read-only, and it never returns release names.
 *
 * "Download this missing episode" (owner only). Seerr can only request whole seasons and refuses a season that is partly
 * in the library, so this asks Sonarr directly: monitor exactly those episodes and search for them. Nothing is deleted,
 * and Sonarr's own quality rules decide what is grabbed.
 */
import { findArr } from '../delete/clients.ts';
import { clean, HttpError, json, upstreamJson, type Ctx, type Res } from '../core.ts';
import { getItem } from '../jellyfin.ts';

interface SonarrEpisode { id: number; seasonNumber: number; episodeNumber: number; hasFile?: boolean; airDateUtc?: string; title?: string }
const MAX = 60;

export type DownloadState = 'downloading' | 'importing' | 'arrived' | 'waiting' | 'paused' | 'stalled' | 'blocked' | 'failed';
export interface EpisodeDownload { episode: number; state: DownloadState; percent?: number; minutesLeft?: number }

interface QueueRecord {
  status?: string; trackedDownloadState?: string; trackedDownloadStatus?: string; errorMessage?: string;
  size?: number; sizeleft?: number; estimatedCompletionTime?: string;
  episode?: { seasonNumber?: number; episodeNumber?: number; hasFile?: boolean };
}

/** Best first: an episode queued twice is described by the copy that is getting somewhere. */
const RANK: DownloadState[] = ['downloading', 'importing', 'waiting', 'paused', 'stalled', 'blocked', 'failed', 'arrived'];

export function downloadState(r: QueueRecord): DownloadState {
  const tracked = (r.trackedDownloadState ?? '').toLowerCase();
  const status = (r.status ?? '').toLowerCase();
  const error = (r.errorMessage ?? '').toLowerCase();
  if (tracked === 'importblocked' || (tracked === 'importpending' && r.trackedDownloadStatus === 'warning')) return 'blocked';
  if (tracked === 'failed' || tracked === 'failedpending') return 'failed';
  if (tracked === 'importpending' || tracked === 'importing' || tracked === 'imported') return 'importing';
  if (error.includes('stalled')) return 'stalled';
  if (error.includes('metadata') || status === 'queued' || status === 'delay' || status === 'downloadclientunavailable') return 'waiting';
  if (status === 'paused') return 'paused';
  if (status === 'failed' || status === 'warning' || error) return 'failed';
  return status === 'completed' ? 'importing' : 'downloading';
}

function described(r: QueueRecord, episode: number, now: number): EpisodeDownload {
  const state = downloadState(r);
  const out: EpisodeDownload = { episode, state };
  if (r.size && r.size > 0) out.percent = Math.max(0, Math.min(100, Math.floor((1 - (r.sizeleft ?? r.size) / r.size) * 100)));
  const eta = state === 'downloading' && r.estimatedCompletionTime ? Date.parse(r.estimatedCompletionTime) - now : NaN;
  if (eta > 0) out.minutesLeft = Math.ceil(eta / 60_000);
  return out;
}

export async function episodeStatus(ctx: Ctx): Promise<Res> {
  const id = ctx.query.get('jellyfinId') ?? '';
  const season = Number(ctx.query.get('season') ?? NaN);
  if (!id || !Number.isInteger(season) || season < 0) throw new HttpError(400, 'bad-request', 'Say which show and season');
  if (!ctx.cfg.sonarrKey) return json(200, { episodes: [] });
  const item = await getItem(ctx, id); // with the caller's token: a show they cannot see says nothing
  if (item.Type !== 'Series') throw new HttpError(400, 'unsupported', 'That is not a show');
  const show = await findArr(ctx, item);
  if (!show) return json(200, { episodes: [] });

  const episodes = await ctx.cache.get(`downloads:${show.id}:${season}`, 5_000, async () => {
    const sonarr = `${ctx.cfg.sonarrUrl}/api/v3`;
    const headers = { 'X-Api-Key': ctx.cfg.sonarrKey };
    const [queue, all] = await Promise.all([
      upstreamJson<QueueRecord[]>(ctx.deps, 'sonarr', `${sonarr}/queue/details?seriesId=${show.id}&includeEpisode=true`, { headers }),
      upstreamJson<SonarrEpisode[]>(ctx.deps, 'sonarr', `${sonarr}/episode?seriesId=${show.id}&seasonNumber=${season}`, { headers }),
    ]);
    const found = new Map<number, EpisodeDownload>();
    for (const e of all) if (e.seasonNumber === season && e.hasFile) found.set(e.episodeNumber, { episode: e.episodeNumber, state: 'arrived' });
    for (const r of queue) {
      const n = r.episode?.episodeNumber;
      // a pack still lists the episodes it has already delivered: those are not waiting on anything
      if (r.episode?.seasonNumber !== season || !n || r.episode.hasFile) continue;
      const next = described(r, n, ctx.deps.now());
      const cur = found.get(n);
      const better = !cur || RANK.indexOf(next.state) < RANK.indexOf(cur.state) || (next.state === cur.state && (next.percent ?? 0) > (cur.percent ?? 0));
      if (better) found.set(n, next);
    }
    return [...found.values()].sort((a, b) => a.episode - b.episode);
  });
  return json(200, { episodes });
}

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
