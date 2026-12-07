import { describe, expect, it } from 'vitest';
import { summarise } from '../src/routes/stats.ts';
import { get, JF_ADMIN_TOKEN, JF_MEMBER_TOKEN, rig, testConfig, type Rig } from './harness.ts';

const NOW = Date.parse('2026-12-01T12:00:00Z');
const UID = 'c'.repeat(32);
const row = (daysAgo: number, sec: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  UserName: 'elaiha', NowPlayingItemId: 'item1', NowPlayingItemName: 'Heat', SeriesName: null, PlaybackDuration: sec, Client: 'Chrome', DeviceName: 'Laptop',
  ActivityDateInserted: new Date(NOW - daysAgo * 864e5).toISOString(), ...over,
});

describe('summarise', () => {
  const rows = [
    row(0.1, 3600, { SeriesName: 'Silo', NowPlayingItemName: 'Order', SeasonNumber: 2, EpisodeNumber: 5, NowPlayingItemId: 'silo' }),
    row(2, 1800, { SeriesName: 'Silo', NowPlayingItemName: 'Hold', SeasonNumber: 2, EpisodeNumber: 4, NowPlayingItemId: 'silo' }),
    row(10, 7200), // a film, outside the last 7 days
    row(40, 600, { Client: 'Jellyfin Android' }),
  ];
  const s = summarise(UID, rows as never, NOW);

  it('adds up watch time for the last 7 days, 30 days and ever', () => {
    expect(s).toMatchObject({ plays: 4, seconds: 13200, last7Seconds: 5400, last30Seconds: 12600, name: 'elaiha' });
    expect(s.lastWatchedAt).toBe(new Date(NOW - 0.1 * 864e5).toISOString());
  });
  it('gives 14 days oldest first with zeros', () => {
    expect(s.days).toHaveLength(14);
    expect(s.days[13]).toEqual({ day: '2026-12-01', seconds: 3600 });
    expect(s.days[11]).toEqual({ day: '2026-11-29', seconds: 1800 });
    expect(s.days[0]?.seconds).toBe(0);
  });
  it('groups episodes under their show and ranks by time', () => {
    expect(s.top[0]).toMatchObject({ title: 'Heat', kind: 'film', plays: 2, seconds: 7800 });
    expect(s.top[1]).toMatchObject({ title: 'Silo', kind: 'show', plays: 2, seconds: 5400, jellyfinId: 'silo' });
  });
  it('lists the newest plays first, episodes with season and number', () => {
    expect(s.recent[0]).toMatchObject({ title: 'Silo', detail: 'S2E5 · Order', seconds: 3600 });
    expect(s.recent[2]?.detail).toBeUndefined();
  });
  it('counts clients and survives junk rows', () => {
    expect(s.clients[0]).toEqual({ name: 'Chrome', plays: 3 });
    const j = summarise(UID, [{ ActivityDateInserted: 'nope' }, { PlaybackDuration: 'x', ActivityDateInserted: new Date(NOW).toISOString() }] as never, NOW, true);
    expect(j).toMatchObject({ plays: 1, seconds: 0, truncated: true });
    expect(summarise(UID, [], NOW)).toMatchObject({ plays: 0, seconds: 0, top: [], recent: [] });
  });
});

describe('GET /stats/user', () => {
  const rigWith = (env: Record<string, string> = { NUTTYFIN_JELLYSTAT_URL: 'http://stat', NUTTYFIN_JELLYSTAT_KEY: 'statkey' }): Rig => {
    const r = rig({ env });
    r.clock.t = NOW;
    r.net.on(c => (c.url.startsWith('http://stat/api/getUserHistory') ? { body: { pages: 1, results: [row(1, 900)] } } : undefined));
    return r;
  };

  it('is for the owner only', async () => {
    const r = rigWith();
    expect((await r.handle(get('/nuttyfin-api/stats/user', JF_MEMBER_TOKEN, `userId=${UID}`))).status).toBe(403);
    expect(r.net.calls.some(c => c.url.startsWith('http://stat'))).toBe(false);
  });

  it('asks Jellystat for that one person with its key and answers with the summary', async () => {
    const r = rigWith();
    const res = await r.handle(get('/nuttyfin-api/stats/user', JF_ADMIN_TOKEN, `userId=${UID}`));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ userId: UID, plays: 1, seconds: 900 });
    const call = r.net.calls.find(c => c.url.startsWith('http://stat'));
    expect(call?.method).toBe('POST');
    expect(call?.headers['x-api-token']).toBe('statkey');
    expect(JSON.parse(call?.body ?? '{}')).toEqual({ userid: UID });
    expect(JSON.stringify(res.body)).not.toContain('statkey');
  });

  it('says so calmly when it is not set up, and rejects odd ids before any upstream call', async () => {
    const off = rig({ env: { NUTTYFIN_JELLYSTAT_KEY: '' } });
    expect((await off.handle(get('/nuttyfin-api/stats/user', JF_ADMIN_TOKEN, `userId=${UID}`))).status).toBe(503);
    const r = rigWith();
    expect((await r.handle(get('/nuttyfin-api/stats/user', JF_ADMIN_TOKEN, 'userId=1;drop table'))).status).toBe(400);
    expect((await r.handle(get('/nuttyfin-api/stats/user', JF_ADMIN_TOKEN))).status).toBe(400);
    expect(r.net.calls.some(c => c.url.startsWith('http://stat'))).toBe(false);
  });

  it('turns a Jellystat outage into a 502 and shows in /health', async () => {
    const r = rig({ env: { NUTTYFIN_JELLYSTAT_URL: 'http://stat', NUTTYFIN_JELLYSTAT_KEY: 'k' } });
    r.net.on(c => (c.url.startsWith('http://stat') ? { status: 500 } : undefined));
    expect((await r.handle(get('/nuttyfin-api/stats/user', JF_ADMIN_TOKEN, `userId=${UID}`))).status).toBe(502);
    const h = await r.handle(get('/nuttyfin-api/health'));
    expect((h.body as { features: { stats: boolean } }).features.stats).toBe(true);
    expect(testConfig().jellystatKey).toBe('');
  });
});
