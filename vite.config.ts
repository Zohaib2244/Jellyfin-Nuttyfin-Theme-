import { execSync } from 'node:child_process';
import { defineConfig, type Plugin } from 'vitest/config';

// Release identity: CI passes the tag (NUTTYFIN_VERSION=v0.2.3); local builds are "dev".
const VERSION = process.env.NUTTYFIN_VERSION || 'dev';
const COMMIT = process.env.NUTTYFIN_COMMIT || (() => { try { return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; } })();

/** Writes /version.json next to index.html: open tabs poll it to notice a new release, the updater health-checks it. */
function versionFile(): Plugin {
  return {
    name: 'nuttyfin-version',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: VERSION, commit: COMMIT, builtAt: new Date().toISOString() }) + '\n' });
    },
  };
}

// Dev: the app talks to /jf (Jellyfin) and /seerr (Seerr) on its own origin, exactly like production behind Caddy.
const JELLYFIN = process.env.NUTTYFIN_JELLYFIN ?? 'http://192.168.1.24:8096';
const SEERR = process.env.NUTTYFIN_SEERR ?? 'http://192.168.1.24:5055';

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(VERSION), __APP_COMMIT__: JSON.stringify(COMMIT) },
  plugins: [versionFile()],
  server: {
    proxy: {
      '/jf': { target: JELLYFIN, changeOrigin: true, ws: true, rewrite: p => p.replace(/^\/jf/, '') },
      '/seerr': { target: SEERR, changeOrigin: true, rewrite: p => p.replace(/^\/seerr/, '') },
      // phase5-7: the optional helper service (npm run helper). Without it the SPA just hides the features that need it.
      '/nuttyfin-api': { target: process.env.NUTTYFIN_HELPER ?? 'http://127.0.0.1:8120', changeOrigin: false },
    },
  },
  build: { target: 'es2022', sourcemap: true },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
