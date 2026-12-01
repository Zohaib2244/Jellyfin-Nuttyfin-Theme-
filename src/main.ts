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

async function boot(): Promise<void> {
  installImageFallback();
  initTv();
  const backend = await createBackend();
  if (backend.mode === 'demo') document.documentElement.dataset.demo = '';

  let router: Router | undefined;
  const shell = mountShell({ backend, navigate: p => router?.navigate(p) });
  router = new Router({ routes, backend, shell, view: shell.view });
  initMotion();

  shell.setUser(backend.currentUser());
  backend.onAuthChange(u => { shell.setUser(u); router?.reguard(); if (u) void checkTvUpdate(backend); });
  setTimeout(() => void checkTvUpdate(backend), 4000);
  router.start();
}

void boot();
