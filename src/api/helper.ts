/**
 * Client for the optional Nuttyfin helper service (helper/, served at /nuttyfin-api). Every method degrades silently:
 * when the service is not deployed `available()` is false, `calendar()` is [] and `chat()` rejects so the caller can
 * use its local brain. Sends the person's own Jellyfin token; the helper checks it with Jellyfin before doing anything.
 * Feature detection looks for JSON `{ ok: true }`: a static host answers unknown paths with index.html, which does not count.
 */
import { currentAuthHeader } from './auth';
import type {
  CalendarEntry, DeleteMode, DeletePlan, DeleteResult, EpisodeDownload, EpisodeSearchResult, HelperApi, HelperHealth, NutbotReply, NutbotTurn, TvRelease, UpdateCheck, UpdateInfo, UpdateStartResult, UserStats,
} from './desk-types';
import { ApiError, createHttp, type Http } from './http';
import { tabStore } from '../lib/storage';

export const HELPER_BASE = '/nuttyfin-api';
const RECHECK_MS = 60_000;
/** When the helper did not answer, do not ask again for this long (across page loads in this tab): no red 502 line on every visit. */
const DOWN_MS = 10 * 60_000;
const DOWN_KEY = 'helperDownAt';

export class HelperClient implements HelperApi {
  private readonly http: Http;
  private probed: { at: number; value: Promise<HelperHealth | null> } | null = null;

  constructor(private readonly getToken: () => string | null) {
    this.http = createHttp({ base: HELPER_BASE, headers: () => ({ Authorization: currentAuthHeader(getToken() ?? undefined) }) });
  }

  /** Forget the cached health (after sign-out / sign-in). */
  reset(): void { this.probed = null; tabStore.remove(DOWN_KEY); }

  health(): Promise<HelperHealth | null> {
    const now = Date.now();
    if (!this.probed || now - this.probed.at > RECHECK_MS) {
      const downAt = tabStore.get<number>(DOWN_KEY, 0);
      if (!this.probed && downAt && now - downAt < DOWN_MS) { // a fresh page load right after a failed probe: stay quiet
        this.probed = { at: now, value: Promise.resolve(null) };
        return this.probed.value;
      }
      const value = this.http<HelperHealth>('/health', { timeoutMs: 4000 })
        .then(h => (h && h.ok === true ? h : null))
        .catch(() => null)
        .then(h => { if (h) tabStore.remove(DOWN_KEY); else tabStore.set(DOWN_KEY, Date.now()); return h; });
      this.probed = { at: now, value };
    }
    return this.probed.value;
  }

  async available(): Promise<boolean> { return (await this.health()) !== null; }

  async calendar(days = 7): Promise<CalendarEntry[]> {
    if (!(await this.available())) return [];
    try {
      const r = await this.http<{ entries?: CalendarEntry[] }>('/calendar', { query: { days }, timeoutMs: 15_000 });
      return Array.isArray(r?.entries) ? r.entries : [];
    } catch { return []; }
  }

  async chat(messages: NutbotTurn[], context: Record<string, unknown>, signal?: AbortSignal): Promise<NutbotReply> {
    const r = await this.http<NutbotReply>('/nutbot/chat', { method: 'POST', body: { messages, context }, signal, timeoutMs: 40_000 });
    if (!r || typeof r.reply !== 'string') throw new Error('NutBot helper gave no reply');
    return { reply: r.reply, picks: Array.isArray(r.picks) ? r.picks : [] };
  }

  async tvLatest(): Promise<TvRelease | null> {
    if (!(await this.available())) return null;
    try {
      const r = await this.http<TvRelease>('/tv/latest', { timeoutMs: 10_000 });
      return r && typeof r.versionCode === 'number' ? r : null;
    } catch { return null; }
  }

  tvDownload(): { url: string; auth: string } {
    return { url: new URL(`${HELPER_BASE}/tv/apk`, location.href).href, auth: currentAuthHeader(this.getToken() ?? undefined) };
  }

  async userStats(jellyfinUserId: string): Promise<UserStats | null> {
    const h = await this.health();
    if (!h?.features.stats) return null;
    try {
      const r = await this.http<UserStats>('/stats/user', { query: { userId: jellyfinUserId }, timeoutMs: 25_000 });
      return r && typeof r.plays === 'number' ? r : null;
    } catch { return null; }
  }

  async episodeStatus(jellyfinId: string, season: number, signal?: AbortSignal): Promise<EpisodeDownload[] | null> {
    try {
      const r = await this.http<{ episodes?: EpisodeDownload[] }>('/episodes/status', { query: { jellyfinId, season }, timeoutMs: 20_000, ...(signal ? { signal } : {}) });
      return Array.isArray(r?.episodes) ? r.episodes : null;
    } catch { return null; }
  }

  async searchEpisodes(input: { jellyfinId: string; season: number; episodes: number[] }): Promise<EpisodeSearchResult> {
    try {
      const r = await this.http<{ episodes?: number[] }>('/episodes/search', { method: 'POST', body: input, timeoutMs: 40_000 });
      return Array.isArray(r?.episodes) ? { ok: true, episodes: r.episodes } : { ok: false, message: 'The helper did not answer properly' };
    } catch (e) { return { ok: false, message: messageOf(e) ?? 'Could not reach the helper' }; }
  }

  deletePlan(jellyfinId: string): Promise<DeletePlan> {
    return this.http<DeletePlan>('/delete/plan', { method: 'POST', body: { jellyfinId }, timeoutMs: 60_000 });
  }

  deleteExecute(input: { jellyfinId: string; mode: DeleteMode; confirm: string; dryRun?: boolean }): Promise<DeleteResult> {
    return this.http<DeleteResult>('/delete/execute', { method: 'POST', body: input, timeoutMs: 120_000 });
  }

  /* Self-update (owner only). Not gated on health(): while the updater restarts the helper, health would be cached as
     "down" for ten minutes, and the Updates page has to keep polling through that. */
  async updateStatus(q: { current?: string; refresh?: boolean }): Promise<UpdateCheck> {
    try {
      const r = await this.http<UpdateInfo>('/update', { query: { current: q.current, refresh: q.refresh ? 1 : undefined }, timeoutMs: 20_000 });
      return r && typeof r.enabled === 'boolean' && r.state && Array.isArray(r.pending) ? { kind: 'ok', info: r } : { kind: 'off' };
    } catch (e) { return updateFailure(e); }
  }

  async updateStart(tag: string): Promise<UpdateStartResult> {
    try {
      await this.http<{ queued: boolean }>('/update', { method: 'POST', body: { tag }, timeoutMs: 20_000 });
      return { ok: true };
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      return { ok: false, status, message: messageOf(e) ?? 'Could not reach the helper' };
    }
  }
}

const messageOf = (e: unknown): string | null => {
  const b = e instanceof ApiError ? (e.body as { message?: unknown } | undefined) : undefined;
  return typeof b?.message === 'string' && b.message ? b.message : null;
};

/** 403 = not the owner (ask once, then never again), 404 = no helper / an older one, anything else = try again later. */
export function updateFailure(e: unknown): UpdateCheck {
  if (e instanceof ApiError) {
    if (e.status === 403) return { kind: 'forbidden' };
    if (e.status === 404 || e.status === 405) return { kind: 'off' };
    return { kind: 'error', message: messageOf(e) ?? (e.status === 0 ? 'Could not reach the helper' : `The helper answered ${e.status}`) };
  }
  if (e instanceof SyntaxError) return { kind: 'off' }; // a static host answered with index.html
  return { kind: 'error', message: 'Could not reach the helper' };
}
