/**
 * Client for the optional Nuttyfin helper service (helper/, served at /nutfin-api). Every method degrades silently:
 * when the service is not deployed `available()` is false, `calendar()` is [] and `chat()` rejects so the caller can
 * use its local brain. Sends the person's own Jellyfin token; the helper checks it with Jellyfin before doing anything.
 * Feature detection looks for JSON `{ ok: true }`: a static host answers unknown paths with index.html, which does not count.
 */
import { currentAuthHeader } from './auth';
import type {
  CalendarEntry, DeleteMode, DeletePlan, DeleteResult, HelperApi, HelperHealth, NutbotReply, NutbotTurn, TvRelease, UserStats,
} from './desk-types';
import { createHttp, type Http } from './http';
import { tabStore } from '../lib/storage';

export const HELPER_BASE = '/nutfin-api';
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

  deletePlan(jellyfinId: string): Promise<DeletePlan> {
    return this.http<DeletePlan>('/delete/plan', { method: 'POST', body: { jellyfinId }, timeoutMs: 60_000 });
  }

  deleteExecute(input: { jellyfinId: string; mode: DeleteMode; confirm: string; dryRun?: boolean }): Promise<DeleteResult> {
    return this.http<DeleteResult>('/delete/execute', { method: 'POST', body: input, timeoutMs: 120_000 });
  }
}
