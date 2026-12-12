import { describe, expect, it } from 'vitest';
import { JF_ADMIN_TOKEN, JF_MEMBER_TOKEN, rig } from './harness.ts';

const SHOW = 'c'.repeat(32);
const PATH = '/nuttyfin-api/episodes/search';

function setup() {
  const r = rig();
  r.clock.t = Date.parse('2026-12-12T12:00:00Z');
  r.net.on(c => (c.url.startsWith(`http://jf/Items/${SHOW}`) ? { body: { Id: SHOW, Name: 'Turtles', Type: 'Series', ProviderIds: { Tvdb: '77' } } } : undefined));
  r.net.on(c => (c.url === 'http://sonarr/api/v3/series?tvdbId=77' ? { body: [{ id: 5, title: 'Turtles', path: '/media/tv/Turtles' }] } : undefined));
  r.net.on(c => (c.url === 'http://sonarr/api/v3/episode?seriesId=5' ? { body: [
    { id: 11, seasonNumber: 1, episodeNumber: 5, hasFile: false, airDateUtc: '2012-10-01T00:00:00Z' },
    { id: 12, seasonNumber: 1, episodeNumber: 6, hasFile: true, airDateUtc: '2012-10-08T00:00:00Z' },
    { id: 13, seasonNumber: 1, episodeNumber: 7, hasFile: false, airDateUtc: '2027-01-01T00:00:00Z' },
  ] } : undefined));
  r.net.on(c => (c.url === 'http://sonarr/api/v3/episode/monitor' || c.url === 'http://sonarr/api/v3/command' ? { body: {} } : undefined));
  const call = (token: string, body: unknown) => r.handle({ method: 'POST', path: PATH, query: new URLSearchParams(), headers: { 'x-emby-token': token }, body });
  const changes = () => r.net.calls.filter(c => c.method !== 'GET').map(c => [c.method, c.url, c.body ? JSON.parse(c.body) : null]);
  return { r, call, changes };
}

describe('search for missing episodes', () => {
  it('monitors and searches only aired episodes Sonarr has no file for', async () => {
    const { call, changes } = setup();
    const res = await call(JF_ADMIN_TOKEN, { jellyfinId: SHOW, season: 1, episodes: [5, 6, 7] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ searching: 1, episodes: [5] });
    expect(changes()).toEqual([
      ['PUT', 'http://sonarr/api/v3/episode/monitor', { episodeIds: [11], monitored: true }],
      ['POST', 'http://sonarr/api/v3/command', { name: 'EpisodeSearch', episodeIds: [11] }],
    ]);
  });
  it('is for the owner only', async () => {
    const { call, changes } = setup();
    expect((await call(JF_MEMBER_TOKEN, { jellyfinId: SHOW, season: 1, episodes: [5] })).status).toBe(403);
    expect(changes()).toEqual([]);
  });
  it('changes nothing when there is nothing to look for, or the request makes no sense', async () => {
    const { call, changes } = setup();
    expect((await call(JF_ADMIN_TOKEN, { jellyfinId: SHOW, season: 1, episodes: [6] })).status).toBe(409);
    expect((await call(JF_ADMIN_TOKEN, { jellyfinId: SHOW, season: 1, episodes: [] })).status).toBe(400);
    expect((await call(JF_ADMIN_TOKEN, { jellyfinId: SHOW, season: 'x', episodes: [5] })).status).toBe(400);
    expect(changes()).toEqual([]);
  });
});
