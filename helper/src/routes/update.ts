/**
 * Self-update of the web app, owner only. The helper never installs anything itself:
 *   - it reads the public GitHub releases (one carries nuttyfin-vX.Y.Z.tar.gz) and the updater's state.json,
 *   - on "Update now" it drops request.json into the shared state dir; a systemd path unit starts the privileged
 *     updater, which deletes the file when it starts and reports progress in state.json.
 *   GET  /update  -> what is deployed, what is newer, the updater's progress
 *   POST /update  {tag} -> 202 {queued: true}
 * Contract with the updater: deploy/updater/ (state.json is written only by the updater, request.json only by us).
 */
import { access, readFile, rename, stat, writeFile, constants as fsc } from 'node:fs/promises';
import { join } from 'node:path';
import { clean, HttpError, json, upstreamJson, type Ctx, type Res } from '../core.ts';

const CACHE_MS = 10 * 60_000;
const REFRESH_GAP_MS = 15_000;
const STUCK_MS = 60_000;
const NOTES_MAX = 2000;
export const NOT_INSTALLED = "The updater isn't installed on the server yet";

/* ── versions ── */

export type Semver = readonly [number, number, number];
const TAG_RE = /^v(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/;

/** "v1.2.3" -> [1, 2, 3]; anything else (no v, pre-release suffix, "dev") -> null. */
export function parseTag(tag: unknown): Semver | null {
  const m = typeof tag === 'string' ? TAG_RE.exec(tag) : null;
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Semantic order of two valid tags: negative when a is older. */
export function compareTags(a: string, b: string): number {
  const x = parseTag(a);
  const y = parseTag(b);
  if (!x || !y) throw new Error(`not a version: ${!x ? a : b}`);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/* ── releases ── */

interface GhAsset { name?: string }
interface GhRelease { tag_name?: string; body?: string | null; published_at?: string | null; html_url?: string; draft?: boolean; prerelease?: boolean; assets?: GhAsset[] }
export interface AppRelease { tag: string; publishedAt: string | null; url: string; notes: string }

/**
 * Release notes are the CI's commit subjects. Keep them as plain lines: no headings, no bullet marks, links reduced to
 * their text, trailing commit hashes dropped, control characters gone, about NOTES_MAX characters in all.
 */
export function cleanNotes(body: unknown, max = NOTES_MAX): string {
  const out: string[] = [];
  let size = 0;
  for (const raw of String(body ?? '').split(/\r?\n/)) {
    let l = raw.trim();
    if (!l || /^#{1,6}\s/.test(l) || /^(-{3,}|\*{3,}|_{3,})$/.test(l) || /^<!--.*-->$/.test(l)) continue;
    l = l.replace(/^(?:[-*+]|\d+[.)])\s+/, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\*\*|__|`/g, '')
      .replace(/\s*\((?:[0-9a-f]{7,40})\)\s*$/i, '')
      .replace(/<[^>]{1,200}>/g, '');
    l = clean(l, 300);
    if (!l) continue;
    if (size + l.length > max) { if (size < max - 20) out.push(`${l.slice(0, max - size - 1).trimEnd()}…`); break; }
    out.push(l);
    size += l.length + 1;
  }
  return out.join('\n');
}

/** Published (not draft, not pre-release) vX.Y.Z releases that carry exactly nuttyfin-<tag>.tar.gz, newest version first. */
export function filterReleases(list: unknown, repo: string): AppRelease[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: AppRelease[] = [];
  for (const r of list as GhRelease[]) {
    if (!r || r.draft || r.prerelease || typeof r.tag_name !== 'string') continue;
    const tag = r.tag_name.trim();
    if (!parseTag(tag) || seen.has(tag)) continue;
    if (!(r.assets ?? []).some(a => a?.name === `nuttyfin-${tag}.tar.gz`)) continue;
    seen.add(tag);
    const url = typeof r.html_url === 'string' && r.html_url.startsWith('https://github.com/') ? r.html_url : `https://github.com/${repo}/releases/tag/${tag}`;
    out.push({ tag, publishedAt: typeof r.published_at === 'string' ? r.published_at : null, url, notes: cleanNotes(r.body) });
  }
  return out.sort((a, b) => compareTags(b.tag, a.tag));
}

/** Everything newer than `base`, newest first. Unknown base: only the newest one (there is nothing to compare with). */
export function pendingSince(releases: AppRelease[], base: string | null): AppRelease[] {
  if (!base || !parseTag(base)) return releases.slice(0, 1);
  return releases.filter(r => compareTags(r.tag, base) > 0);
}

/* ── the state dir ── */

export type RunState = 'idle' | 'running' | 'ok' | 'failed' | 'rolled-back';
export interface UpdaterState {
  deployed: string | null; previous: string | null; state: RunState; target: string | null; message: string;
  startedAt: string | null; finishedAt: string | null; log: string[]; helperRestarting: boolean;
}
const STATES: readonly RunState[] = ['idle', 'running', 'ok', 'failed', 'rolled-back'];
const tagOrNull = (v: unknown): string | null => (typeof v === 'string' && parseTag(v) ? v : null);
const isoOrNull = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);

/** state.json as the updater wrote it, defensively: anything odd becomes the neutral value, text is cleaned. */
export function parseState(raw: unknown): UpdaterState {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    deployed: tagOrNull(o.deployed),
    previous: tagOrNull(o.previous),
    state: STATES.includes(o.state as RunState) ? (o.state as RunState) : 'idle',
    target: tagOrNull(o.target),
    message: clean(o.message, 300),
    startedAt: isoOrNull(o.startedAt),
    finishedAt: isoOrNull(o.finishedAt),
    log: Array.isArray(o.log) ? o.log.slice(-40).map(l => clean(l, 400)) : [],
    helperRestarting: o.helperRestarting === true,
  };
}

async function readJson(path: string): Promise<unknown> {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return null; }
}

/** The dir exists and the helper may read and write it. */
export async function updaterInstalled(dir: string): Promise<boolean> {
  try {
    const st = await stat(dir);
    if (!st.isDirectory()) return false;
    await access(dir, fsc.R_OK | fsc.W_OK | fsc.X_OK);
    return true;
  } catch { return false; }
}

export async function readState(dir: string): Promise<UpdaterState> {
  return parseState(await readJson(join(dir, 'state.json')));
}

export interface Queue { queued: boolean; stuck: boolean; tag: string | null; since: string | null }

/** request.json present = waiting for the updater to pick it up. Longer than a minute = it is not going to (path unit off). */
export async function readQueue(dir: string, now: number): Promise<Queue> {
  const path = join(dir, 'request.json');
  let mtime: number;
  try { mtime = (await stat(path)).mtimeMs; } catch { return { queued: false, stuck: false, tag: null, since: null }; }
  const req = (await readJson(path)) as { tag?: unknown; at?: unknown } | null;
  const at = typeof req?.at === 'string' && !Number.isNaN(Date.parse(req.at)) ? Date.parse(req.at) : mtime;
  return { queued: true, stuck: now - at > STUCK_MS, tag: tagOrNull(req?.tag), since: new Date(at).toISOString() };
}

/** Write request.json the only safe way: a temp file in the same dir, then rename (the path unit never sees half a file). */
export async function writeRequest(dir: string, req: { tag: string; by: string; at: string }): Promise<void> {
  const tmp = join(dir, 'request.json.tmp');
  await writeFile(tmp, `${JSON.stringify({ tag: req.tag, by: req.by, at: req.at })}\n`, { mode: 0o640 });
  await rename(tmp, join(dir, 'request.json'));
}

/* ── the routes ── */

interface ReleaseCache { at: number; list: AppRelease[] }

export class UpdateService {
  private cache: ReleaseCache | null = null;
  private inflight: Promise<ReleaseCache> | null = null;
  private lastRefresh = -Infinity;
  private writing = false;

  /** Cached for 10 minutes; `refresh` skips the cache at most once per 15 s. A GitHub failure falls back to the old copy. */
  async releases(ctx: Ctx, refresh: boolean): Promise<{ list: AppRelease[]; at: number; stale: boolean }> {
    const now = ctx.deps.now();
    let force = false;
    if (refresh && now - this.lastRefresh >= REFRESH_GAP_MS) { force = true; this.lastRefresh = now; }
    if (!force && this.cache && now - this.cache.at < CACHE_MS) return { ...this.cache, stale: false };
    try {
      const c = await this.load(ctx);
      return { ...c, stale: false };
    } catch (e) {
      if (this.cache) return { ...this.cache, stale: true };
      const why = e instanceof HttpError ? e.message : 'GitHub did not answer';
      throw new HttpError(502, 'github-error', `Could not check GitHub for updates (${why})`);
    }
  }

  private load(ctx: Ctx): Promise<ReleaseCache> {
    this.inflight ??= (async () => {
      const { githubRepo: repo, githubToken: token } = ctx.cfg;
      const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'nuttyfin-helper' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const raw = await upstreamJson<unknown>(ctx.deps, 'GitHub', `https://api.github.com/repos/${repo}/releases?per_page=30`, { headers, timeoutMs: 15_000 });
      this.cache = { at: ctx.deps.now(), list: filterReleases(raw, repo) };
      return this.cache;
    })().finally(() => { this.inflight = null; });
    return this.inflight;
  }

  async get(ctx: Ctx): Promise<Res> {
    const dir = ctx.cfg.updateDir;
    const enabled = await updaterInstalled(dir);
    const st = enabled ? await readState(dir) : parseState(null);
    const q: Queue = enabled ? await readQueue(dir, ctx.deps.now()) : { queued: false, stuck: false, tag: null, since: null };
    let rel: { list: AppRelease[]; at: number; stale: boolean };
    try {
      rel = await this.releases(ctx, ctx.query.get('refresh') === '1');
    } catch (e) {
      if (enabled) throw e;
      rel = { list: [], at: 0, stale: true }; // nothing to install with anyway: say "not installed", not "GitHub is down"
    }
    const current = tagOrNull(ctx.query.get('current'));
    const base = st.deployed ?? current;
    const latest = rel.list[0] ?? null;
    return json(200, {
      enabled,
      ...(enabled ? {} : { reason: NOT_INSTALLED }),
      deployed: st.deployed,
      current: base,
      latest: latest ? { tag: latest.tag, publishedAt: latest.publishedAt, url: latest.url } : null,
      available: !!latest && (!base || compareTags(latest.tag, base) > 0),
      pending: latest ? pendingSince(rel.list, base).map(r => ({ tag: r.tag, publishedAt: r.publishedAt, notes: r.notes })) : [],
      state: { state: st.state, target: st.target, message: st.message, startedAt: st.startedAt, finishedAt: st.finishedAt, log: st.log, helperRestarting: st.helperRestarting },
      queued: q.queued,
      queuedTag: q.tag,
      stuck: q.stuck,
      checkedAt: rel.at ? new Date(rel.at).toISOString() : null,
      ...(rel.stale ? { stale: true } : {}),
    });
  }

  async post(ctx: Ctx): Promise<Res> {
    const dir = ctx.cfg.updateDir;
    if (!(await updaterInstalled(dir))) throw new HttpError(503, 'updater-missing', NOT_INSTALLED);
    const tag = (ctx.body && typeof ctx.body === 'object' ? (ctx.body as { tag?: unknown }).tag : undefined);
    if (typeof tag !== 'string' || !parseTag(tag)) throw new HttpError(400, 'bad-tag', 'Pick a release to install');
    const { list } = await this.releases(ctx, false);
    if (!list.some(r => r.tag === tag)) throw new HttpError(400, 'unknown-release', `${tag} is not a release that can be installed`);
    if (this.writing) throw new HttpError(409, 'busy', 'An update is already queued');
    this.writing = true;
    try {
      if ((await readQueue(dir, ctx.deps.now())).queued) throw new HttpError(409, 'queued', 'An update is already queued');
      if ((await readState(dir)).state === 'running') throw new HttpError(409, 'running', 'An update is already running');
      await writeRequest(dir, { tag, by: clean(ctx.user.name, 100) || ctx.user.id, at: new Date(ctx.deps.now()).toISOString() });
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(500, 'write-failed', 'Could not hand the update to the updater');
    } finally { this.writing = false; }
    return json(202, { queued: true });
  }
}
