/**
 * Demo version of the helper service so everything that needs it can be reviewed in ?demo=1:
 * the On TV calendar, the remote NutBot brain and the smart Remove dialog (plan + dry run + simulated delete).
 * `?nohelper=1` pretends the service is not installed, to see the silent fallbacks.
 */
import type {
  CalendarEntry, DeleteMode, DeletePlan, DeleteResult, DeleteStepResult, HelperApi, HelperHealth, NutbotPick, NutbotReply, NutbotTurn, UpdateCheck, UpdateInfo, UpdateStartResult, UserStats,
} from './desk-types';
import { ApiError } from './http';
import type { Episode, Title } from './types';

export interface DemoHelperCtx {
  isAdmin(): boolean;
  upcoming(): Promise<Episode[]>;
  /** library titles to pick from, in a stable order */
  titles(): Title[];
  titleById(id: string): Title | undefined;
  /** the demo's own "remove from Jellyfin" */
  removeFromJellyfin(id: string): Promise<void>;
}

const GB = 1024 ** 3;
const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
const off = (): boolean => typeof location !== 'undefined' && new URLSearchParams(location.search).has('nohelper');
const hash = (s: string): number => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

export function createDemoHelper(ctx: DemoHelperCtx): HelperApi {
  const health: HelperHealth = { ok: true, version: 'demo', features: { calendar: true, nutbot: true, delete: true, deleteEnabled: true, stats: true, episodeSearch: true } };

  const plan = (id: string): DeletePlan => {
    const t = ctx.titleById(id);
    if (!t) throw new ApiError(404, 'not-found', 'Not found');
    const series = t.kind === 'series';
    const size = (series ? 38 : 6.4 + (hash(id) % 9)) * GB;
    const seeding = hash(id) % 3 !== 0;
    const files = series ? 24 : 1;
    const modes: DeletePlan['modes'] = {
      'jellyfin-only': { freedBytes: seeding ? 0 : size, keptBytes: seeding ? size : 0, steps: ['Delete it in Jellyfin'] },
      'arr-and-files': { freedBytes: seeding ? 0 : size, keptBytes: seeding ? size : 0, steps: [`Remove it from ${series ? 'Sonarr' : 'Radarr'} and delete its files`, 'Delete it in Jellyfin'] },
      'arr-and-files-and-torrent': { freedBytes: size, keptBytes: 0, steps: ['Remove the torrent and its data from qBittorrent', `Remove it from ${series ? 'Sonarr' : 'Radarr'} and delete its files`, 'Delete it in Jellyfin'] },
    };
    return {
      jellyfinId: id, title: t.name, kind: t.kind,
      arr: { app: series ? 'sonarr' : 'radarr', id: 100 + (hash(id) % 400), title: t.name, path: `/media/${series ? 'TV Shows' : 'Movies'}/${t.name}` },
      files: { count: files, bytes: size },
      torrents: [{ hash: (hash(id).toString(16) + 'a1b2c3d4e5f60718').slice(0, 40).padEnd(40, '0'), name: `${t.name.replace(/\s+/g, '.')}.1080p.WEB-DL`, state: seeding ? 'stalledUP' : 'pausedUP', seeding, ratio: 0.6 + (hash(id) % 20) / 10, sizeBytes: size, sharedFiles: files }],
      hardlinked: true, measured: true,
      modes,
      notes: seeding
        ? ['The torrent is still seeding and shares these files, so deleting only from Jellyfin gives no space back.']
        : ['The torrent has finished seeding, so deleting the library copy frees the space.'],
      deleteEnabled: health.features.deleteEnabled,
    };
  };

  const execute = async (input: { jellyfinId: string; mode: DeleteMode; confirm: string; dryRun?: boolean }): Promise<DeleteResult> => {
    const p = plan(input.jellyfinId);
    if (input.confirm.trim().toLowerCase() !== p.title.trim().toLowerCase()) throw new ApiError(400, 'client', 'Confirm does not match', { error: 'confirm-mismatch' });
    const dryRun = input.dryRun !== false;
    const steps: DeleteStepResult[] = [];
    const want = p.modes[input.mode].steps;
    const kinds: Array<DeleteStepResult['step']> = input.mode === 'jellyfin-only' ? ['jellyfin'] : input.mode === 'arr-and-files' ? ['arr', 'jellyfin'] : ['torrent', 'arr', 'jellyfin'];
    for (const [i, step] of kinds.entries()) {
      await sleep(dryRun ? 150 : 700);
      steps.push({ step, label: want[i] ?? step, status: dryRun ? 'dry-run' : 'done' });
      if (!dryRun && step === 'jellyfin') await ctx.removeFromJellyfin(input.jellyfinId);
    }
    return { dryRun, mode: input.mode, ok: true, steps, freedBytes: p.modes[input.mode].freedBytes };
  };

  const chat = async (messages: NutbotTurn[]): Promise<NutbotReply> => {
    await sleep(700);
    const last = [...messages].reverse().find(m => m.role === 'user')?.text ?? '';
    const titles = ctx.titles();
    const start = titles.length ? hash(last) % titles.length : 0;
    const chosen = [0, 7, 19].map(k => titles[(start + k) % Math.max(1, titles.length)]).filter((t): t is Title => !!t);
    const picks: NutbotPick[] = chosen.slice(0, 2).map(t => ({ kind: 'library', id: t.id, title: t.name, why: t.genres[0] ? `A good ${t.genres[0].toLowerCase()} pick that fits "${last.slice(0, 40)}".` : 'Fits what you asked for.' }));
    picks.push({ kind: 'request', tmdbId: 1022789, mediaType: 'movie', title: 'Inside Out 2', why: 'Not in the library yet, but it matches the mood. You can ask for it.' });
    return { reply: `Here is what I would put on, thinking about "${last.slice(0, 60)}". The first two are ready to play. I added one more you could ask for.`, picks };
  };

  const updates = createDemoUpdates(ctx);

  return {
    updateStatus: updates.status,
    updateStart: updates.start,
    available: async () => !off(),
    health: async () => (off() ? null : health),
    calendar: async (): Promise<CalendarEntry[]> => {
      if (off()) return [];
      const eps = await ctx.upcoming();
      const entries: CalendarEntry[] = eps.map(e => ({
        kind: 'episode', airs: e.premiered ?? new Date().toISOString(), title: e.seriesName, subtitle: e.name, season: e.season, episode: e.episode, overview: e.overview,
        jellyfin: { seriesId: e.seriesId, episodeId: e.missing ? undefined : e.id }, inLibrary: !e.missing, downloaded: !e.missing,
      }));
      // two shows Sonarr knows but the library does not have yet
      const day = 864e5;
      const t0 = new Date(); t0.setHours(21, 0, 0, 0);
      entries.push(
        { kind: 'episode', airs: new Date(t0.getTime() + 2 * day).toISOString(), title: 'Slow Horses', subtitle: 'Strange Bedfellows', season: 5, episode: 1, inLibrary: false, downloaded: false, overview: 'The slow horses are back on the clock.' },
        { kind: 'episode', airs: new Date(t0.getTime() + 4 * day).toISOString(), title: 'Pluribus', subtitle: 'We Are Us', season: 1, episode: 6, inLibrary: false, downloaded: false },
      );
      return entries.sort((a, b) => a.airs.localeCompare(b.airs));
    },
    chat: async (messages, _context) => {
      if (off()) throw new ApiError(503, 'server', 'down');
      return chat(messages);
    },
    tvLatest: async () => (off() ? null : { tag: 'v0.2.0', versionCode: 200, notes: '- feat: demo update', publishedAt: new Date().toISOString(), size: 2_400_000 }),
    tvDownload: () => ({ url: '/nuttyfin-api/tv/apk', auth: '' }),
    userStats: async (id: string): Promise<UserStats | null> => {
      if (off() || !ctx.isAdmin()) return null;
      await sleep(300);
      const h = hash(id);
      const titles = ctx.titles();
      const pick = (k: number): Title | undefined => titles[(h + k * 7) % Math.max(1, titles.length)];
      const now = Date.now();
      const days = Array.from({ length: 14 }, (_, i) => ({ day: new Date(now - (13 - i) * 864e5).toISOString().slice(0, 10), seconds: ((h >> i) & 3) === 0 ? 0 : (((h >> (i + 3)) % 5) + 1) * 1500 }));
      days[13] = { day: days[13]?.day ?? '', seconds: 2400 }; // watched today, so "last watched 3 h ago" is true
      const last7 = days.slice(7).reduce((n, d) => n + d.seconds, 0);
      const ks = [1, 2, 3, 4, 5].map(pick).filter((t): t is Title => !!t);
      return {
        userId: id, name: 'Demo viewer', plays: 41 + (h % 30), seconds: 180_000 + (h % 90_000), last7Seconds: last7, last30Seconds: last7 * 3 + 9000,
        lastWatchedAt: new Date(now - 3 * 3600e3).toISOString(), days,
        top: ks.map((t, i) => ({ title: t.name, kind: t.kind === 'series' ? 'show' as const : 'film' as const, plays: 12 - i * 2, seconds: 30_000 - i * 5000, jellyfinId: t.id })),
        recent: ks.slice(0, 4).map((t, i) => ({ title: t.name, ...(t.kind === 'series' ? { detail: `S1E${i + 2} · Chapter ${i + 2}` } : {}), at: new Date(now - (i * 20 + 3) * 3600e3).toISOString(), seconds: 1200 + i * 900, jellyfinId: t.id })),
        clients: [{ name: 'Chrome', plays: 28 }, { name: 'Jellyfin Android', plays: 9 }],
      };
    },
    episodeStatus: async () => [],
    searchEpisodes: async input => ({ ok: true, episodes: input.episodes }),
    deletePlan: async (id: string) => {
      if (!ctx.isAdmin()) throw new ApiError(403, 'forbidden', 'Admin only');
      await sleep(350);
      return plan(id);
    },
    deleteExecute: async input => {
      if (!ctx.isAdmin()) throw new ApiError(403, 'forbidden', 'Admin only');
      return execute(input);
    },
  };
}

/**
 * A believable updater for ?demo=1. The server "runs" v0.2.3; v0.2.4 and v0.2.5 are out. "Update now" walks
 * queued -> running (log lines arrive, the helper "restarts" for a moment so GETs fail) -> ok over about eight seconds.
 * ?upd=off (updater not installed), ?upd=none (up to date), ?upd=fail (rolls back), ?upd=stuck (path unit off) show the rest.
 */
function createDemoUpdates(ctx: DemoHelperCtx): { status: NonNullable<HelperApi['updateStatus']>; start: NonNullable<HelperApi['updateStart']> } {
  const mode = (): string => (typeof location !== 'undefined' ? new URLSearchParams(location.search).get('upd') ?? '' : '');
  const day = 864e5;
  const RELEASES = [
    { tag: 'v0.2.5', publishedAt: new Date(Date.now() - 0.2 * day).toISOString(), notes: 'feat: update the app from the account menu\nfeat: a polite "Nuttyfin was updated" note for everyone\nfix: the Ends at label no longer jumps on seek' },
    { tag: 'v0.2.4', publishedAt: new Date(Date.now() - 2 * day).toISOString(), notes: 'feat: find or upload subtitles from Details\nfix: Continue watching keeps its place after the player closes' },
    { tag: 'v0.2.3', publishedAt: new Date(Date.now() - 6 * day).toISOString(), notes: 'feat: pause screen' },
  ];
  let deployed = mode() === 'none' ? 'v0.2.5' : 'v0.2.3';
  let run: { tag: string; t0: number } | null = null;
  let last: { state: UpdateInfo['state']['state']; target: string | null; message: string; finishedAt: string | null; log: string[] } = { state: 'idle', target: null, message: '', finishedAt: null, log: [] };
  const STEPS = ['Downloading nuttyfin-TAG.tar.gz', 'Checking the checksum', 'Unpacking into releases/TAG', 'Switching current -> TAG', 'Restarting the helper', 'Health check: /version.json says TAG'];

  const snapshot = (): UpdateInfo => {
    const now = Date.now();
    let queued = false;
    let stuck = false;
    let restarting = false;
    let state = last;
    let startedAt: string | null = null;
    if (run) {
      const t = now - run.t0;
      startedAt = new Date(run.t0 + 1500).toISOString();
      if (mode() === 'stuck') { queued = true; stuck = t > 6000; }
      else if (t < 1500) queued = true;
      else {
        const steps = Math.min(STEPS.length, Math.floor((t - 1500) / 900) + 1);
        const log = STEPS.slice(0, steps).map(l => l.replaceAll('TAG', run?.tag ?? ''));
        restarting = steps === 5;
        if (steps === STEPS.length && t > 1500 + STEPS.length * 900) {
          const fail = mode() === 'fail';
          last = fail
            ? { state: 'rolled-back', target: run.tag, message: `The health check failed, so ${deployed} was put back.`, finishedAt: new Date().toISOString(), log: [...log.slice(0, 5), 'Health check failed: /version.json did not answer', `Rolled back to ${deployed}`] }
            : { state: 'ok', target: run.tag, message: `Installed ${run.tag}.`, finishedAt: new Date().toISOString(), log: [...log, 'Done'] };
          if (!fail) deployed = run.tag;
          run = null;
          state = last;
        } else state = { state: 'running', target: run.tag, message: `Installing ${run.tag}`, finishedAt: null, log };
      }
    }
    const pending = RELEASES.filter(r => (Number(r.tag.split('.')[2]) > Number(deployed.split('.')[2])));
    const latest = RELEASES[0];
    return {
      enabled: true, deployed, current: deployed,
      latest: latest ? { tag: latest.tag, publishedAt: latest.publishedAt, url: `https://github.com/example/nuttyfin/releases/tag/${latest.tag}` } : null,
      available: pending.length > 0, pending,
      state: { state: state.state, target: state.target, message: state.message, startedAt, finishedAt: state.finishedAt, log: state.log, helperRestarting: restarting },
      queued, queuedTag: queued ? run?.tag ?? null : null, stuck, checkedAt: new Date(now - 4 * 60_000).toISOString(),
    };
  };

  return {
    status: async ({ refresh }): Promise<UpdateCheck> => {
      if (off()) return { kind: 'off' };
      if (!ctx.isAdmin()) return { kind: 'forbidden' };
      await sleep(refresh ? 600 : 250);
      if (mode() === 'off') return { kind: 'ok', info: { ...snapshot(), enabled: false, reason: "The updater isn't installed on the server yet", deployed: null } };
      const info = snapshot();
      if (info.state.helperRestarting) return { kind: 'error', message: 'The helper answered 502' }; // the helper is restarting
      return { kind: 'ok', info };
    },
    start: async (tag): Promise<UpdateStartResult> => {
      if (!ctx.isAdmin()) return { ok: false, status: 403, message: 'Only the server owner can do that' };
      await sleep(300);
      if (mode() === 'off') return { ok: false, status: 503, message: "The updater isn't installed on the server yet" };
      if (run) return { ok: false, status: 409, message: 'An update is already queued' };
      if (!RELEASES.some(r => r.tag === tag)) return { ok: false, status: 400, message: `${tag} is not a release that can be installed` };
      run = { tag, t0: Date.now() };
      return { ok: true };
    },
  };
}
