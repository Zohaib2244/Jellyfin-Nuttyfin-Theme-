import './styles/fonts.css';
import './styles/tokens.css';
import './styles/palettes.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/backgrounds.css';
import './styles/motion.css';
import { createBackend } from './api';
import { installImageFallback } from './lib/dom';
import { initMotion } from './lib/motion-dom';
import { Router } from './router';
import { routes } from './routes';
import { mountShell } from './ui/shell/shell';
import { checkTvUpdate, initTv } from './ui/tv';
import { initLiveVersion } from './ui/update/live';
import { APP_VERSION, IS_RELEASE } from './lib/version';

async function boot(): Promise<void> {
  installImageFallback();
  const tv = initTv();
  const backend = await createBackend();
  if (backend.mode === 'demo') document.documentElement.dataset.demo = '';

  let router: Router | undefined;
  // TV mode (the Google TV app, or ?tv=1): a separate remote-first interface on the same router and pages contract
  const shell = tv
    ? (await import('./tv/shell')).mountTvShell({ backend, navigate: p => router?.navigate(p) })
    : mountShell({ backend, navigate: p => router?.navigate(p) });
  const table = tv ? (await import('./tv/routes')).tvRoutes : routes;
  router = new Router({ routes: table, backend, shell, view: shell.view });
  initMotion();

  shell.setUser(backend.currentUser());
  backend.onAuthChange(u => { shell.setUser(u); router?.reguard(); if (u) void checkTvUpdate(backend); });
  setTimeout(() => void checkTvUpdate(backend), 4000);
  router.start();

  // "Nuttyfin was updated": release builds watch /version.json. Demo only: ?fakever=v0.0.1 pretends this tab runs an
  // older release (and that v0.2.5 is live) so the pill can be reviewed without a real deploy.
  const fake = backend.mode === 'demo' ? new URLSearchParams(location.search).get('fakever') : null;
  if (fake && /^v\d+\.\d+\.\d+$/.test(fake)) initLiveVersion({ tv, appVersion: fake, isRelease: true, fetchLive: async () => 'v0.2.5' });
  else initLiveVersion({ tv, appVersion: APP_VERSION, isRelease: IS_RELEASE });
}

void boot();
