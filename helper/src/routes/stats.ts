/**
 * "Person stats" for the owner: one person's watch time, favourites and recent plays, from Jellystat's play history.
 * Admin only (the route table checks it). Read-only. The Jellystat API key stays here; the SPA never sees it.
 */
import { clean, HttpError, json, upstreamJson, type Ctx, type Res } from '../core.ts';

interface HistoryRow {
  UserName?: string; NowPlayingItemId?: string; NowPlayingItemName?: string; SeriesName?: string | null; SeasonNumber?: number | null; EpisodeNumber?: number | null;
  PlaybackDuration?: number | string | null; ActivityDateInserted?: string; Client?: string; DeviceName?: string;
}
interface History { pages?: number; results?: HistoryRow[] }

export interface UserStats {
  userId: string;
  name?: string;
  plays: number;
  seconds: number;
  last7Seconds: number;
  last30Seconds: number;
  lastWatchedAt?: string;
  /** the last 14 days, oldest first, a zero for days nothing was watched */
  days: Array<{ day: string; seconds: number }>;
  top: Array<{ title: string; kind: 'show' | 'film'; plays: number; seconds: number; jellyfinId?: string }>;
  recent: Array<{ title: string; detail?: string; at: string; seconds: number; jellyfinId?: string }>;
  clients: Array<{ name: string; plays: number }>;
  /** more history exists than was read (only the newest rows are counted) */
  truncated?: boolean;
}

const DAY = 864e5;
const ROWS = 1000;
const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** Pure: rows -> stats. `now` is the server clock in ms. Exported for tests. */
export function summarise(userId: string, rows: HistoryRow[], now: number, truncated = false): UserStats {
  const list = rows
    .map(r => ({ r, at: Date.parse(r.ActivityDateInserted ?? ''), sec: Math.max(0, Number(r.PlaybackDuration) || 0) }))
    .filter(x => Number.isFinite(x.at))
    .sort((a, b) => b.at - a.at);
  const sum = (since: number): number => list.reduce((n, x) => (x.at >= since ? n + x.sec : n), 0);

  const perDay = new Map<string, number>();
  for (let i = 13; i >= 0; i--) perDay.set(dayOf(now - i * DAY), 0);
  for (const x of list) { const d = dayOf(x.at); if (perDay.has(d)) perDay.set(d, (perDay.get(d) ?? 0) + x.sec); }

  const titles = new Map<string, { title: string; kind: 'show' | 'film'; plays: number; seconds: number; jellyfinId?: string }>();
  const clients = new Map<string, number>();
  for (const { r, sec } of list) {
    const show = !!r.SeriesName;
    const title = clean(show ? r.SeriesName : r.NowPlayingItemName, 120);
    if (!title) continue;
    const key = `${show ? 's' : 'f'}:${title}`;
    const t = titles.get(key) ?? { title, kind: show ? 'show' as const : 'film' as const, plays: 0, seconds: 0, jellyfinId: r.NowPlayingItemId || undefined };
    t.plays++; t.seconds += sec;
    titles.set(key, t);
    const c = clean(r.Client, 40);
    if (c) clients.set(c, (clients.get(c) ?? 0) + 1);
  }

  return {
    userId,
    name: clean(list.find(x => x.r.UserName)?.r.UserName, 60) || undefined,
    plays: list.length,
    seconds: sum(0),
    last7Seconds: sum(now - 7 * DAY),
    last30Seconds: sum(now - 30 * DAY),
    lastWatchedAt: list[0] ? new Date(list[0].at).toISOString() : undefined,
    days: [...perDay].map(([day, seconds]) => ({ day, seconds })),
    top: [...titles.values()].sort((a, b) => b.seconds - a.seconds || b.plays - a.plays).slice(0, 6),
    recent: list.slice(0, 8).map(({ r, at, sec }) => {
      const show = !!r.SeriesName;
      return {
        title: clean(show ? r.SeriesName : r.NowPlayingItemName, 120),
        ...(show ? { detail: clean(`S${r.SeasonNumber ?? '?'}E${r.EpisodeNumber ?? '?'} · ${r.NowPlayingItemName ?? ''}`, 120) } : {}),
        at: new Date(at).toISOString(), seconds: sec, jellyfinId: r.NowPlayingItemId || undefined,
      };
    }),
    clients: [...clients].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([name, plays]) => ({ name, plays })),
    ...(truncated ? { truncated: true } : {}),
  };
}

export async function userStats(ctx: Ctx): Promise<Res> {
  if (!ctx.cfg.jellystatKey) throw new HttpError(503, 'stats-not-configured', 'Person stats are not set up on the helper (NUTTYFIN_JELLYSTAT_KEY)');
  const id = (ctx.query.get('userId') ?? '').trim();
  if (!/^[0-9a-f-]{8,40}$/i.test(id)) throw new HttpError(400, 'bad-user', 'userId must be a Jellyfin user id');
  const stats = await ctx.cache.get(`stats:${id}`, 60_000, async () => {
    const h = await upstreamJson<History>(ctx.deps, 'jellystat', `${ctx.cfg.jellystatUrl}/api/getUserHistory?size=${ROWS}&page=1`, {
      method: 'POST', headers: { 'x-api-token': ctx.cfg.jellystatKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ userid: id }), timeoutMs: 20_000,
    });
    return summarise(id, Array.isArray(h?.results) ? h.results : [], ctx.deps.now(), (h?.pages ?? 1) > 1);
  });
  return json(200, stats);
}
