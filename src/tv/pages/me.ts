/** TV account page: who is signed in, sign out, and (in a browser) leave TV mode. */
import { html } from '../../lib/html';
import type { Page } from '../../pages/types';
import { icon } from '../../ui/icons';

const page: Page = {
  title: 'Me',
  render(ctx) {
    const u = ctx.backend.currentUser();
    const inApp = /NuttyfinTV/.test(navigator.userAgent);
    const el = document.createElement('div');
    el.className = 'tv-page tv-me-page';
    el.innerHTML = html`<div class="tv-hero in"><h1 class="tv-htitle">${u?.name ?? 'Signed out'}</h1><p class="tv-meta">Signed in to Nuttyfin${inApp ? ' on this TV' : ''}</p></div>
      <div class="tv-acts">
        <button type="button" class="tv-btn" data-act="out" data-first>${icon('logout')}<span>Sign out</span></button>
        ${inApp ? '' : html`<a class="tv-btn" href="?tv=0#/">${icon('grid')}<span>Leave TV mode</span></a>`}
      </div>`.value;
    el.querySelector('[data-act="out"]')?.addEventListener('click', () => { void ctx.backend.signOut(); });
    return el;
  },
};
export default page;
