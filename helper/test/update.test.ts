import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseRepo } from '../src/config.ts';
import { cleanNotes, compareTags, filterReleases, NOT_INSTALLED, parseState, parseTag, pendingSince, writeRequest } from '../src/routes/update.ts';
import { get, JF_MEMBER_TOKEN, post, rig, type Rig } from './harness.ts';

const REPO = 'Zohaib2244/Jellyfin-Nuttyfin-Theme-';
const GH = `https://api.github.com/repos/${REPO}/releases?per_page=30`;
const asset = (tag: string) => ({ name: `nuttyfin-${tag}.tar.gz` });
const RELEASES = [
  { tag_name: 'v0.3.0', draft: true, assets: [asset('v0.3.0')] },
  { tag_name: 'v0.2.10', body: '## What changed\n- feat: updates from the account menu (abc1234)\n- fix: [player](https://x/y) keeps time', published_at: '2026-12-06T10:00:00Z', html_url: 'https://github.com/x/y/releases/tag/v0.2.10', assets: [asset('v0.2.10'), { name: 'other.zip' }] },
  { tag_name: 'v0.2.9-rc.1', assets: [asset('v0.2.9-rc.1')] },
  { tag_name: 'v0.2.8', prerelease: true, assets: [asset('v0.2.8')] },
  { tag_name: 'v0.2.4', body: '* fix: one', published_at: '2026-12-02T10:00:00Z', assets: [asset('v0.2.4')] },
  { tag_name: 'v0.2.5', body: '- feat: two', published_at: '2026-12-03T10:00:00Z', assets: [asset('v0.2.5')] },
  { tag_name: 'v0.2.6', body: 'no tarball', assets: [{ name: 'nuttyfin-v0.2.6.zip' }, { name: 'nuttyfin-v0.2.6.tar.gz.sha256' }] },
  { tag_name: 'v0.2.3', body: '- the one we run', assets: [asset('v0.2.3')] },
];

describe('versions', () => {
  it('parses only vX.Y.Z', () => {
    expect(parseTag('v1.2.3')).toEqual([1, 2, 3]);
    for (const bad of ['1.2.3', 'v1.2', 'v1.2.3-rc.1', 'dev', '', null, 'v1.2.3 ', 'vv1.2.3']) expect(parseTag(bad)).toBeNull();
  });
  it('compares semantically, not as text', () => {
    expect(compareTags('v0.2.10', 'v0.2.9')).toBeGreaterThan(0);
    expect(compareTags('v0.10.0', 'v0.9.99')).toBeGreaterThan(0);
    expect(compareTags('v1.0.0', 'v1.0.0')).toBe(0);
    expect(compareTags('v0.2.3', 'v0.2.4')).toBeLessThan(0);
    expect(() => compareTags('dev', 'v1.0.0')).toThrow();
  });
  it('repo names are owner/name only', () => {
    expect(parseRepo('a/b')).toBe('a/b');
    expect(parseRepo('a/b/c')).toBeNull();
    expect(parseRepo('../x')).toBeNull();
    expect(parseRepo('a/b?x=1')).toBeNull();
  });
});

describe('releases', () => {
  it('keeps published vX.Y.Z releases with the exact tarball, newest version first', () => {
    const list = filterReleases(RELEASES, REPO);
    expect(list.map(r => r.tag)).toEqual(['v0.2.10', 'v0.2.5', 'v0.2.4', 'v0.2.3']);
    expect(list[0]?.url).toBe('https://github.com/x/y/releases/tag/v0.2.10');
    expect(list[1]?.url).toBe(`https://github.com/${REPO}/releases/tag/v0.2.5`);
    expect(filterReleases({ message: 'rate limited' }, REPO)).toEqual([]);
  });
  it('notes are plain lines: no headings, bullets, links or hashes; capped', () => {
    expect(cleanNotes('## What changed\n- feat: updates from the account menu (abc1234)\n- fix: [player](https://x/y) keeps time\n\n**bold** `code`\r\n<b>x</b>\u0007'))
      .toBe('feat: updates from the account menu\nfix: player keeps time\nbold code\nx');
    const long = cleanNotes(Array.from({ length: 200 }, (_, i) => `- change number ${i} with some words`).join('\n'));
    expect(long.length).toBeLessThanOrEqual(2000);
    expect(long.length).toBeGreaterThan(1800);
    expect(cleanNotes(null)).toBe('');
  });
  it('pending = everything newer than the base, newest first; unknown base = only the newest', () => {
    const list = filterReleases(RELEASES, REPO);
    expect(pendingSince(list, 'v0.2.4').map(r => r.tag)).toEqual(['v0.2.10', 'v0.2.5']);
    expect(pendingSince(list, 'v0.2.10')).toEqual([]);
    expect(pendingSince(list, null).map(r => r.tag)).toEqual(['v0.2.10']);
  });
  it('state.json is read defensively', () => {
    expect(parseState({ deployed: 'v0.2.3', state: 'weird', log: ['a\u0000b', 3], message: 'x'.repeat(500), helperRestarting: 'yes' }))
      .toMatchObject({ deployed: 'v0.2.3', previous: null, state: 'idle', log: ['a b', '3'], helperRestarting: false });
    expect(parseState(null).state).toBe('idle');
  });
});

describe('GET/POST /nuttyfin-api/update', () => {
  let dir: string;
  let root: string;
  beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'nuttyfin-upd-')); dir = join(root, 'state'); await mkdir(dir); });
  afterEach(async () => { await rm(root, { recursive: true, force: true }); });

  const setup = (opts: { releases?: unknown; status?: number; env?: Record<string, string> } = {}): Rig & { gh: () => number } => {
    const r = rig({ env: { NUTTYFIN_UPDATE_DIR: dir, ...opts.env } });
    let fail = opts.status;
    r.net.on(c => (c.url === GH ? (fail ? { status: fail, body: { message: 'API rate limit exceeded' } } : { body: opts.releases ?? RELEASES }) : undefined));
    return Object.assign(r, { gh: () => r.net.calls.filter(c => c.url === GH).length, fail: (s?: number) => { fail = s; } });
  };
  const state = (s: object) => writeFile(join(dir, 'state.json'), JSON.stringify(s));

  it('reports deployed, latest, pending and the updater state', async () => {
    const r = setup();
    await state({ deployed: 'v0.2.4', previous: 'v0.2.3', state: 'ok', target: null, message: 'Installed v0.2.4', log: ['done'] });
    const res = await r.handle(get('/nuttyfin-api/update'));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      enabled: true, deployed: 'v0.2.4', available: true, queued: false, stuck: false,
      latest: { tag: 'v0.2.10', publishedAt: '2026-12-06T10:00:00Z' },
      pending: [{ tag: 'v0.2.10', notes: 'feat: updates from the account menu\nfix: player keeps time' }, { tag: 'v0.2.5', notes: 'feat: two' }],
      state: { state: 'ok', message: 'Installed v0.2.4', log: ['done'], helperRestarting: false },
    });
    expect((res.body as { reason?: string }).reason).toBeUndefined();
    const call = r.net.calls.find(c => c.url === GH);
    expect(call?.headers['authorization']).toBeUndefined();
  });

  it('without a deploy record it compares with the build the browser runs (?current)', async () => {
    const r = setup();
    const a = await r.handle(get('/nuttyfin-api/update', undefined, 'current=v0.2.10'));
    expect(a.body).toMatchObject({ deployed: null, current: 'v0.2.10', available: false, pending: [] });
    const b = await r.handle(get('/nuttyfin-api/update', undefined, 'current=v0.2.5'));
    expect(b.body).toMatchObject({ available: true, pending: [{ tag: 'v0.2.10' }] });
    const c = await r.handle(get('/nuttyfin-api/update', undefined, 'current=dev'));
    expect(c.body).toMatchObject({ current: null, available: true, pending: [{ tag: 'v0.2.10' }] });
  });

  it('owner only; a token raises the GitHub limit', async () => {
    const r = setup({ env: { NUTTYFIN_GITHUB_TOKEN: 'ghtok' } });
    expect((await r.handle(get('/nuttyfin-api/update', JF_MEMBER_TOKEN))).status).toBe(403);
    expect((await r.handle(post('/nuttyfin-api/update', { tag: 'v0.2.10' }, JF_MEMBER_TOKEN))).status).toBe(403);
    expect((await r.handle(get('/nuttyfin-api/update', null))).status).toBe(401);
    expect(r.gh()).toBe(0);
    const ok = await r.handle(get('/nuttyfin-api/update'));
    expect(r.net.calls.find(c => c.url === GH)?.headers['authorization']).toBe('Bearer ghtok');
    expect(JSON.stringify(ok.body)).not.toContain('ghtok');
  });

  it('caches GitHub for 10 minutes; refresh=1 at most every 15 s', async () => {
    const r = setup();
    await r.handle(get('/nuttyfin-api/update'));
    await r.handle(get('/nuttyfin-api/update'));
    expect(r.gh()).toBe(1);
    await r.handle(get('/nuttyfin-api/update', undefined, 'refresh=1'));
    expect(r.gh()).toBe(2);
    r.clock.t += 5000;
    await r.handle(get('/nuttyfin-api/update', undefined, 'refresh=1'));
    expect(r.gh()).toBe(2); // too soon: the cached copy
    r.clock.t += 11_000;
    await r.handle(get('/nuttyfin-api/update', undefined, 'refresh=1'));
    expect(r.gh()).toBe(3);
    r.clock.t += 10 * 60_000 + 1;
    await r.handle(get('/nuttyfin-api/update'));
    expect(r.gh()).toBe(4);
  });

  it('GitHub trouble: the cached copy marked stale, else a clear 502', async () => {
    const r = setup({ status: 403 });
    const bad = await r.handle(get('/nuttyfin-api/update'));
    expect(bad.status).toBe(502);
    expect((bad.body as { message: string }).message).toMatch(/Could not check GitHub for updates/);
    const r2 = setup();
    await r2.handle(get('/nuttyfin-api/update'));
    (r2 as unknown as { fail: (s?: number) => void }).fail(500);
    r2.clock.t += 11 * 60_000;
    const stale = await r2.handle(get('/nuttyfin-api/update'));
    expect(stale.status).toBe(200);
    expect(stale.body).toMatchObject({ stale: true, latest: { tag: 'v0.2.10' } });
  });

  it('not installed: enabled false with the reason; POST is a 503', async () => {
    const r = setup({ env: { NUTTYFIN_UPDATE_DIR: join(root, 'missing') } });
    const res = await r.handle(get('/nuttyfin-api/update'));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ enabled: false, reason: NOT_INSTALLED, deployed: null, queued: false });
    const p = await r.handle(post('/nuttyfin-api/update', { tag: 'v0.2.10' }));
    expect(p.status).toBe(503);
    // GitHub being down too does not turn "not installed" into an error
    const r2 = setup({ status: 500, env: { NUTTYFIN_UPDATE_DIR: join(root, 'missing') } });
    expect((await r2.handle(get('/nuttyfin-api/update'))).body).toMatchObject({ enabled: false, latest: null });
  });

  it('POST queues a validated tag, written atomically with the signed-in name', async () => {
    const r = setup();
    const res = await r.handle(post('/nuttyfin-api/update', { tag: 'v0.2.10', by: 'mallory', extra: '"; rm -rf /' }));
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ queued: true });
    const files = await readdir(dir);
    expect(files).toEqual(['request.json']); // no .tmp left behind
    const req = JSON.parse(await readFile(join(dir, 'request.json'), 'utf8'));
    expect(req).toEqual({ tag: 'v0.2.10', by: 'Owner', at: new Date(r.clock.t).toISOString() });
    const got = await r.handle(get('/nuttyfin-api/update'));
    expect(got.body).toMatchObject({ queued: true, queuedTag: 'v0.2.10', stuck: false });
  });

  it('refuses unknown, malformed and filtered-out tags', async () => {
    const r = setup();
    for (const tag of ['v9.9.9', 'v0.3.0', 'v0.2.8', 'v0.2.6', '../../etc', 'v0.2.10\n', 42, undefined]) {
      const res = await r.handle(post('/nuttyfin-api/update', { tag }));
      expect(res.status, String(tag)).toBe(400);
    }
    expect((await r.handle(post('/nuttyfin-api/update', null))).status).toBe(400);
    expect(await readdir(dir)).toEqual([]);
  });

  it('409 while queued or running; queued over a minute is stuck', async () => {
    const r = setup();
    expect((await r.handle(post('/nuttyfin-api/update', { tag: 'v0.2.10' }))).status).toBe(202);
    const again = await r.handle(post('/nuttyfin-api/update', { tag: 'v0.2.5' }));
    expect(again.status).toBe(409);
    expect(JSON.parse(await readFile(join(dir, 'request.json'), 'utf8')).tag).toBe('v0.2.10');
    r.clock.t += 61_000;
    expect((await r.handle(get('/nuttyfin-api/update'))).body).toMatchObject({ queued: true, stuck: true });

    await rm(join(dir, 'request.json')); // the updater picked it up
    await state({ deployed: 'v0.2.4', state: 'running', target: 'v0.2.10', message: 'Installing v0.2.10', startedAt: new Date().toISOString(), log: ['download'], helperRestarting: true });
    const run = await r.handle(get('/nuttyfin-api/update'));
    expect(run.body).toMatchObject({ queued: false, stuck: false, state: { state: 'running', target: 'v0.2.10', helperRestarting: true } });
    expect((await r.handle(post('/nuttyfin-api/update', { tag: 'v0.2.10' }))).status).toBe(409);
    await state({ deployed: 'v0.2.4', state: 'rolled-back', target: 'v0.2.10', message: 'Rolled back' });
    expect((await r.handle(post('/nuttyfin-api/update', { tag: 'v0.2.10' }))).status).toBe(202);
  });

  it('writeRequest never leaves a half file under the watched name', async () => {
    await writeRequest(dir, { tag: 'v1.0.0', by: 'x', at: '2026-12-07T00:00:00.000Z' });
    await writeRequest(dir, { tag: 'v1.0.1', by: 'x', at: '2026-12-07T00:00:01.000Z' });
    expect(await readdir(dir)).toEqual(['request.json']);
    expect(JSON.parse(await readFile(join(dir, 'request.json'), 'utf8')).tag).toBe('v1.0.1');
  });
});
