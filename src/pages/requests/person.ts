/**
 * "Person stats" for the owner: how much a person watches, what they watch and what they played last, from Jellystat via
 * the helper. A dialog opened from "asked by NAME" on a request row and from the approve review, so the owner can see
 * who is asking before saying yes. Owner only; says so calmly when the helper or Jellystat is not set up.
 */
import type { Backend } from '../../api/backend';
import type { UserStats } from '../../api/desk-types';
import { relativeTime, watchTime } from '../../lib/format';
import { html, type SafeHtml } from '../../lib/html';
import { nutbot } from '../../ui/nutbot';
import { openDialog, type DialogHandle } from '../common/dialog';
import { ic } from '../common/icons';
import { dayBars } from './model';

export interface PersonTarget { name: string; jellyfinId: string }

const shortDay = (iso: string): string => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

export function openPersonStats(backend: Backend, who: PersonTarget): DialogHandle {
  const dlg = openDialog(html`<div class="rq-sheet-load" role="status"><span class="spin" aria-hidden="true"></span><span>Looking at what ${who.name} watches…</span></div>`, {
    label: `${who.name}: viewing`, className: 'wide rq-dlg rq-pdlg',
  });
  void load();
  return dlg;

  async function load(): Promise<void> {
    const s = await backend.helper.userStats(who.jellyfinId).catch(() => null);
    if (!dlg.el.isConnected) return;
    if (!s) {
      dlg.body.innerHTML = html`<div class="okview">${nutbot(64, 'sleepy')}<h2 tabindex="-1" data-autofocus>No viewing stats right now</h2>
        <p>Person stats come from Jellystat through the helper service. It is either not set up yet (the helper needs a Jellystat key) or not answering.</p>
        <div class="acts"><button class="btn primary" type="button" data-close>Close</button></div></div>`.value;
      dlg.body.querySelector<HTMLElement>('[data-autofocus]')?.focus();
      return;
    }
    dlg.body.innerHTML = view(s).value;
    dlg.body.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true });
    dlg.body.onclick = e => { if (e.target instanceof Element && e.target.closest('[data-go]')) dlg.close(); };
  }

  function view(s: UserStats): SafeHtml {
    const now = new Date();
    const bars = dayBars(s.days);
    const tile = (label: string, value: string, sub = ''): SafeHtml => html`<div class="rq-pstat"><span>${label}</span><b>${value}</b>${sub ? html`<small>${sub}</small>` : ''}</div>`;
    const link = (id: string | undefined, text: string): SafeHtml => (id ? html`<a href="#/title/${id}" data-go>${text}</a>` : html`<span>${text}</span>`);
    return html`<article class="rq-person" aria-labelledby="rqph">
      <div class="rq-phead"><span class="rq-avatar" aria-hidden="true">${who.name.slice(0, 1).toUpperCase()}</span>
        <div><p class="rq-stepno">Viewing</p><h2 id="rqph" tabindex="-1" data-autofocus>${who.name}</h2>
        <p class="lead">${s.lastWatchedAt ? `Last watched ${relativeTime(s.lastWatchedAt, now).toLowerCase()}` : 'Has not watched anything yet'}${s.plays ? ` · ${s.plays} play${s.plays === 1 ? '' : 's'} in all` : ''}</p></div></div>
      <div class="rq-pstats">${tile('Last 7 days', watchTime(s.last7Seconds))}${tile('Last 30 days', watchTime(s.last30Seconds))}${tile('All time', watchTime(s.seconds))}</div>
      ${s.truncated ? html`<p class="note">Only the newest ${s.plays} plays are counted.</p>` : ''}
      <h3 class="rq-dh3">Last 14 days</h3>
      <ol class="rq-pbars" aria-label="Watch time per day, last 14 days">${bars.map(b => html`<li title="${shortDay(b.day)}: ${watchTime(b.seconds)}"><i style="height:${b.pct}%"></i><span class="sr">${shortDay(b.day)}: ${watchTime(b.seconds)}</span></li>`)}</ol>
      ${s.top.length ? html`<h3 class="rq-dh3">Watches most</h3>
        <ul class="rq-plist">${s.top.map(t => html`<li>${link(t.jellyfinId, t.title)}<small>${t.kind === 'show' ? 'Show' : 'Film'} · ${t.plays} play${t.plays === 1 ? '' : 's'} · ${watchTime(t.seconds)}</small></li>`)}</ul>` : ''}
      ${s.recent.length ? html`<h3 class="rq-dh3">Played lately</h3>
        <ul class="rq-plist">${s.recent.map(t => html`<li>${link(t.jellyfinId, t.title)}<small>${t.detail ? `${t.detail} · ` : ''}${relativeTime(t.at, now).toLowerCase()} · ${watchTime(t.seconds)}</small></li>`)}</ul>` : ''}
      ${s.clients.length ? html`<p class="rq-pclients">${ic('info')}<span>Watches on ${s.clients.map(c => c.name).join(', ')}.</span></p>` : ''}
      <div class="acts"><button class="btn primary" type="button" data-close>Close</button></div>
    </article>`;
  }
}
