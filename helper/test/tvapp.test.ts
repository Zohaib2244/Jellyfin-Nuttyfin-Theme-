import { describe, expect, it } from 'vitest';
import { pickRelease, versionCodeOf } from '../src/routes/tvapp.ts';
import { get, JF_MEMBER_TOKEN, rig } from './harness.ts';

const releases = [
  { tag_name: 'v0.3.0', draft: true, assets: [{ name: 'a.apk' }] },
  { tag_name: 'v0.2.1', prerelease: true, assets: [{ name: 'a.apk' }] },
  { tag_name: 'v0.2.0', body: '## [0.2.0] - 2026-12-01\n### Features\n- Faster', published_at: '2026-12-01T20:00:00Z', assets: [{ name: 'notes.txt' }, { name: 'nuttyfin-tv-v0.2.0.apk', size: 12, browser_download_url: 'https://git.avns.site/zohaib/nuttyfin-tv/releases/download/v0.2.0/nuttyfin-tv-v0.2.0.apk' }] },
  { tag_name: 'v0.1.0', assets: [{ name: 'old.apk' }] },
];

describe('TV app releases', () => {
  it('version codes from tags', () => {
    expect(versionCodeOf('v1.2.3')).toBe(10203);
    expect(versionCodeOf('nuttyfin-tv-v0.1.0')).toBe(100);
    expect(versionCodeOf('latest')).toBeNull();
  });
  it('skips drafts, pre-releases and releases without an APK', () => {
    expect(pickRelease(releases as never)).toMatchObject({ tag: 'v0.2.0', versionCode: 200, notes: '### Features\n- Faster', size: 12 });
    expect(pickRelease([])).toBeNull();
  });

  const withForgejo = () => {
    const r = rig({ env: { NUTTYFIN_FORGEJO_URL: 'http://forgejo', NUTTYFIN_FORGEJO_TOKEN: 'ftok', NUTTYFIN_TV_REPO: 'zohaib/nuttyfin-tv' } });
    r.net.on(c => {
      if (c.url === 'http://forgejo/api/v1/repos/zohaib/nuttyfin-tv/releases?limit=10') return { body: releases };
      if (c.url === 'http://forgejo/zohaib/nuttyfin-tv/releases/download/v0.2.0/nuttyfin-tv-v0.2.0.apk') return { text: 'APKBYTES' };
      return undefined;
    });
    return r;
  };

  it('any signed-in person can check and download; the token stays on the helper', async () => {
    const r = withForgejo();
    const l = await r.handle(get('/nuttyfin-api/tv/latest', JF_MEMBER_TOKEN));
    expect(l.status).toBe(200);
    expect(l.body).toEqual({ tag: 'v0.2.0', versionCode: 200, notes: '### Features\n- Faster', publishedAt: '2026-12-01T20:00:00Z', size: 12 });
    const a = await r.handle(get('/nuttyfin-api/tv/apk', JF_MEMBER_TOKEN));
    expect(a.status).toBe(200);
    expect(new TextDecoder().decode(a.body as Uint8Array)).toBe('APKBYTES');
    expect(a.headers?.['Content-Type']).toBe('application/vnd.android.package-archive');
    expect(r.net.calls.filter(c => c.url.startsWith('http://forgejo')).every(c => c.headers['authorization'] === 'token ftok')).toBe(true);
    expect(JSON.stringify(l.body)).not.toContain('ftok');
    expect((await r.handle(get('/nuttyfin-api/tv/latest', null))).status).toBe(401);
  });

  it('off without a token', async () => {
    const r = rig({ env: { NUTTYFIN_FORGEJO_TOKEN: '' } });
    expect((await r.handle(get('/nuttyfin-api/tv/latest', JF_MEMBER_TOKEN))).status).toBe(503);
  });
});
