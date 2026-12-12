/**
 * The whole API as one function: Req -> Res. server.ts adapts it to node:http, tests call it directly with fake upstreams.
 * Every route (health included) first checks the caller's Jellyfin token; admin-only routes then check isAdministrator.
 */
import { Authenticator, requireAdmin } from './auth.ts';
import { TtlCache } from './cache.ts';
import type { Config } from './config.ts';
import { clean, HttpError, json, type Ctx, type Deps, type Req, type Res } from './core.ts';
import { RateLimiter } from './ratelimit.ts';
import { calendar } from './routes/calendar.ts';
import { deleteExecute, deletePlan } from './routes/delete.ts';
import { episodeStatus, searchEpisodes } from './routes/episodes.ts';
import { ChatService } from './routes/nutbot.ts';
import { userStats } from './routes/stats.ts';
import { tvApk, tvLatest } from './routes/tvapp.ts';
import { UpdateService } from './routes/update.ts';

export const VERSION = '0.1.0';
const PREFIX = '/nuttyfin-api';
/** Pre-rename address, still answered for TV app builds and browser tabs that were opened before it changed. */
const LEGACY_PREFIX = '/nutfin-api';

export function createApp(cfg: Config, deps: Deps): (req: Req) => Promise<Res> {
  const auth = new Authenticator(cfg, deps);
  const cache = new TtlCache(() => deps.now());
  const chat = new ChatService(new RateLimiter(cfg.chatPerMin));
  const updates = new UpdateService();

  type Handler = (ctx: Ctx) => Promise<Res>;
  const routes: Record<string, { method: 'GET' | 'POST'; admin?: boolean; run: Handler }> = {
    '/health': {
      method: 'GET',
      run: async () => json(200, {
        ok: true, version: VERSION,
        features: { calendar: !!cfg.sonarrKey, updates: true, stats: !!cfg.jellystatKey, tvUpdates: !!cfg.forgejoToken, nutbot: true, delete: !!(cfg.radarrKey || cfg.sonarrKey), deleteEnabled: cfg.allowDelete, episodeSearch: !!cfg.sonarrKey },
      }),
    },
    '/calendar': { method: 'GET', run: calendar },
    '/tv/latest': { method: 'GET', run: tvLatest },
    '/tv/apk': { method: 'GET', run: tvApk },
    '/stats/user': { method: 'GET', admin: true, run: userStats },
    '/nutbot/chat': { method: 'POST', run: ctx => chat.handle(ctx) },
    '/episodes/status': { method: 'GET', run: episodeStatus },
    '/episodes/search': { method: 'POST', admin: true, run: searchEpisodes },
    '/delete/plan': { method: 'POST', admin: true, run: deletePlan },
    '/delete/execute': { method: 'POST', admin: true, run: deleteExecute },
    '/update': { method: 'GET', admin: true, run: ctx => updates.get(ctx) },
    // one path, two methods: the method-specific key is looked up first
    'POST /update': { method: 'POST', admin: true, run: ctx => updates.post(ctx) },
  };

  return async function handle(req: Req): Promise<Res> {
    try {
      const prefix = req.path.startsWith(`${PREFIX}/`) ? PREFIX : req.path.startsWith(`${LEGACY_PREFIX}/`) ? LEGACY_PREFIX : null;
      if (!prefix) throw new HttpError(404, 'not-found', 'Not found');
      const path = req.path.slice(prefix.length).replace(/\/+$/, '');
      const route = (path.startsWith('/') ? routes[`${req.method} ${path}`] : undefined) ?? routes[path];
      if (!route) throw new HttpError(404, 'not-found', 'Not found');
      if (req.method !== route.method) throw new HttpError(405, 'method-not-allowed', 'Wrong method', { Allow: route.method });
      const user = await auth.authenticate(req.headers);
      if (route.admin) requireAdmin(user);
      return await route.run({ cfg, deps, cache, user, query: req.query, body: req.body });
    } catch (e) {
      if (e instanceof HttpError) return { status: e.status, body: { error: e.code, message: e.message }, headers: e.headers };
      console.error('helper: unexpected error:', clean((e as Error)?.message ?? e, 300));
      return json(500, { error: 'internal', message: 'Something went wrong in the helper' });
    }
  };
}
