import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { get, rig } from './harness.ts';

// The project was renamed nutfin -> nuttyfin on 7 December 2026. These keep the old spellings working during the switch.
describe('pre-rename compatibility', () => {
  it('reads NUTTYFIN_* settings, and the old NUTFIN_* names when the new one is missing', () => {
    const c = loadConfig({ NUTFIN_ALLOW_DELETE: '1', NUTFIN_HELPER_PORT: '9001', NUTTYFIN_TV_REPO: 'new/repo', NUTFIN_TV_REPO: 'old/repo' });
    expect(c.allowDelete).toBe(true);
    expect(c.port).toBe(9001);
    expect(c.tvRepo).toBe('new/repo');
  });

  it('answers both /nuttyfin-api and the old /nutfin-api address', async () => {
    const r = rig();
    expect((await r.handle(get('/nuttyfin-api/health'))).status).toBe(200);
    expect((await r.handle(get('/nutfin-api/health'))).status).toBe(200);
    expect((await r.handle(get('/other-api/health'))).status).toBe(404);
  });
});
