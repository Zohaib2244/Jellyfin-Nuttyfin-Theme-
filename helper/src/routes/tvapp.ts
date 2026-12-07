/**
 * Updates for the Google TV app (repo nuttyfin-tv). Its APKs are attached to Forgejo releases, which need a sign-in,
 * so the helper reads them with its own token and passes them on to signed-in TVs. The token never leaves the helper.
 *   GET /tv/latest -> { tag, versionCode, notes, publishedAt, size } of the newest release that has an .apk
 *   GET /tv/apk    -> that .apk
 * Version codes come from the tag: v1.2.3 -> 10203 (the app is built with the same rule).
 */
import { clean, HttpError, json, upstreamJson, type Ctx, type Res } from '../core.ts';

interface Asset { name?: string; size?: number; browser_download_url?: string; uuid?: string }
interface Release { tag_name?: string; body?: string; published_at?: string; draft?: boolean; prerelease?: boolean; assets?: Asset[] }

/** v1.2.3 -> 10203, nuttyfin-tv-v0.1.0 -> 100. null for anything that is not a version. */
export function versionCodeOf(tag: string): number | null {
  const m = /v?(\d{1,3})\.(\d{1,2})\.(\d{1,2})$/.exec(tag.trim());
  return m ? Number(m[1]) * 10_000 + Number(m[2]) * 100 + Number(m[3]) : null;
}

export interface TvRelease { tag: string; versionCode: number; notes: string; publishedAt?: string; size?: number; asset: Asset }

/** The newest published release with an .apk attached (Forgejo lists newest first). */
export function pickRelease(list: Release[]): TvRelease | null {
  for (const r of list) {
    if (r.draft || r.prerelease || !r.tag_name) continue;
    const code = versionCodeOf(r.tag_name);
    const apk = (r.assets ?? []).find(a => a.name?.toLowerCase().endsWith('.apk'));
    if (code == null || !apk) continue;
    return { tag: r.tag_name, versionCode: code, notes: (r.body ?? '').split('\n').map(l => clean(l, 200)).filter(l => l && !l.startsWith('## ')).join('\n').slice(0, 2000), publishedAt: r.published_at, size: apk.size, asset: apk };
  }
  return null;
}

async function latest(ctx: Ctx): Promise<TvRelease> {
  if (!ctx.cfg.forgejoToken) throw new HttpError(503, 'tv-updates-off', 'TV app updates are not set up on the helper (NUTTYFIN_FORGEJO_TOKEN)');
  const r = await ctx.cache.get('tv-releases', 120_000, () => upstreamJson<Release[]>(ctx.deps, 'forgejo', `${ctx.cfg.forgejoUrl}/api/v1/repos/${ctx.cfg.tvRepo}/releases?limit=10`, {
    headers: { Authorization: `token ${ctx.cfg.forgejoToken}` },
  }));
  const pick = pickRelease(Array.isArray(r) ? r : []);
  if (!pick) throw new HttpError(404, 'no-release', 'No TV app release yet');
  return pick;
}

export async function tvLatest(ctx: Ctx): Promise<Res> {
  const r = await latest(ctx);
  return json(200, { tag: r.tag, versionCode: r.versionCode, notes: r.notes, publishedAt: r.publishedAt, size: r.size });
}

export async function tvApk(ctx: Ctx): Promise<Res> {
  const r = await latest(ctx);
  const url = r.asset.browser_download_url;
  if (!url) throw new HttpError(404, 'no-release', 'The release has no download');
  // Forgejo builds the download link from its public ROOT_URL: fetch the same path from the LAN address instead
  const path = new URL(url).pathname;
  let res: Response;
  try {
    res = await ctx.deps.fetch(`${ctx.cfg.forgejoUrl}${path}`, { headers: { Authorization: `token ${ctx.cfg.forgejoToken}` }, signal: AbortSignal.timeout(120_000) });
  } catch { throw new HttpError(502, 'forgejo-unreachable', 'forgejo did not answer'); }
  if (!res.ok) throw new HttpError(502, 'forgejo-error', `forgejo answered ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  return { status: 200, body: bytes, headers: { 'Content-Type': 'application/vnd.android.package-archive', 'Content-Disposition': `attachment; filename="nuttyfin-tv-${r.tag}.apk"` } };
}
