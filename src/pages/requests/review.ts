/**
 * The owner's review before saying yes. Approve on a waiting request opens this instead of approving blind:
 * which seasons of a show to allow (any of the ones asked for), which quality to download, then Approve.
 * Nothing is changed until Approve is pressed; an untouched review approves the request exactly as asked.
 */
import type { Backend } from '../../api/backend';
import { explainRequestError } from '../../api/seerr-desk';
import type { DeskRequest, RequestReview, SeasonInfo, SeerrCapabilities } from '../../api/desk-types';
import { html, type SafeHtml } from '../../lib/html';
import { nutbot } from '../../ui/nutbot';
import { openDialog, type DialogHandle } from '../common/dialog';
import { ic } from '../common/icons';
import { openPersonStats } from './person';
import { approveLabel, qualityChoices, reviewEdits, reviewStartProfile } from './model';
import { metaOf, posterOf } from './ui';

export interface ReviewEnv {
  backend: Backend;
  caps: SeerrCapabilities;
  /** the helper can show a person's viewing stats */
  stats?: boolean;
  toast(message: string): void;
  /** After the request was approved (or declined): reload the list. */
  onDone(): void;
}

export function openApproveReview(env: ReviewEnv, r: DeskRequest): DialogHandle {
  const named = r.title || `this ${r.mediaType === 'tv' ? 'show' : 'film'}`;
  const dlg = openDialog(html`<div class="rq-sheet-load" role="status"><span class="spin" aria-hidden="true"></span><span>Opening ${named}…</span></div>`, {
    label: `Approve ${named}`, className: 'rq-dlg',
  });
  void load();
  return dlg;

  async function load(): Promise<void> {
    const seerr = env.backend.seerr;
    const [cur, d] = await Promise.all([seerr.requestReview(r.id), r.mediaType === 'tv' ? seerr.detail('tv', r.tmdbId).catch(() => null) : Promise.resolve(null)]);
    if (!dlg.el.isConnected) return;
    if (!cur) {
      dlg.body.innerHTML = html`<div class="okview">${nutbot(64, 'sleepy')}<h2 tabindex="-1" data-autofocus>Could not open that request</h2><p>It may have been decided already, or the request service is not answering.</p><div class="acts"><button class="btn primary" type="button" data-close>Close</button></div></div>`.value;
      dlg.body.querySelector<HTMLElement>('[data-autofocus]')?.focus();
      env.onDone();
      return;
    }
    show(cur, d?.seasons ?? []);
  }

  function show(cur: RequestReview, info: SeasonInfo[]): void {
    const tv = cur.mediaType === 'tv';
    const profiles = env.caps.profiles[tv ? 'tv' : 'movie'];
    const choices = profiles ? qualityChoices(profiles.list, profiles.defaultId) : [];
    const picked = new Set<number>(cur.seasons);
    const st = { profile: reviewStartProfile(cur, profiles?.defaultId) };
    const seasonInfo = (n: number): SeasonInfo | undefined => info.find(s => s.number === n);

    const seasonsBlock = (): SafeHtml => html`<div class="blk"><span class="lbl" id="rv-sl">Which seasons to download?</span>
      <p class="note">${cur.requestedBy || 'They'} asked for ${cur.seasons.length === 1 ? 'this season' : `these ${cur.seasons.length} seasons`}. Untick the ones you do not want.</p>
      <ul class="rq-seasons" role="group" aria-labelledby="rv-sl">${cur.seasons.map(n => {
    const s = seasonInfo(n);
    const eps = s?.episodes ? `${s.episodes} episodes` : '';
    const year = s?.airDate ? s.airDate.slice(0, 4) : '';
    return html`<li><label><input type="checkbox" name="season" value="${n}" checked>
        <span class="n">${s?.name || (n === 0 ? 'Specials' : `Season ${n}`)}</span><span class="e">${[eps, year].filter(Boolean).join(' · ')}</span></label></li>`;
  })}</ul></div>`;

    const next = html`<div class="rq-step2">
      <div class="head">${posterOf({ ...r, title: named }, 185)}<div><p class="rq-stepno">Say yes</p><h2 id="rvh" tabindex="-1" data-autofocus>Approve ${named}</h2><p class="lead">${[metaOf(r.mediaType, r.year), cur.requestedBy ? `asked by ${cur.requestedBy}` : '', cur.is4k ? '4K' : ''].filter(Boolean).join(' · ')}</p>
        ${env.stats && cur.requestedByJfId ? html`<button class="btn sm ghost" type="button" id="rv-who">${ic('info')}What does ${cur.requestedBy || 'they'} watch?</button>` : ''}</div></div>
      ${tv && cur.seasons.length ? seasonsBlock() : html`<p class="rq-plain">${ic('film')}<span>${tv ? 'The whole show will be downloaded.' : 'The film will be downloaded as soon as a copy can be found.'}</span></p>`}
      ${profiles ? html`<div class="blk"><label class="lbl" for="rv-q">Quality</label>
        <select id="rv-q" class="rq-select">${choices.map(c => html`<option value="${c.value}" ${c.value === st.profile ? 'selected' : ''}>${c.label}</option>`)}</select>
        <p class="note rq-profile" id="rv-prof">Server profile: ${choices.find(c => c.value === st.profile)?.profile || 'default'}</p>
        <p class="note">${cur.profileId != null && st.profile ? 'They chose this quality themselves.' : 'Standard is the server\'s usual choice. Bigger files take longer and may need converting to play.'}</p></div>` : ''}
      <p class="rq-fail" id="rvmsg" role="alert" hidden></p>
      <div class="acts">
        <button class="btn" type="button" data-close>Not yet</button>
        <button class="btn" type="button" id="rv-no">${ic('x')}Decline</button>
        <button class="btn primary" type="button" id="rv-go">${ic('check')}<span id="rv-golbl">${approveLabel(cur, picked)}</span></button>
      </div></div>`.value;
    dlg.body.innerHTML = next;
    dlg.body.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true });

    const go = dlg.body.querySelector<HTMLButtonElement>('#rv-go') as HTMLButtonElement;
    const no = dlg.body.querySelector<HTMLButtonElement>('#rv-no') as HTMLButtonElement;
    const sync = (): void => {
      (dlg.body.querySelector('#rv-golbl') as HTMLElement).textContent = approveLabel(cur, picked);
      go.disabled = tv && cur.seasons.length > 0 && !cur.seasons.some(n => picked.has(n));
    };
    sync();

    dlg.body.onchange = e => {
      const t = e.target;
      if (t instanceof HTMLInputElement && t.name === 'season') { if (t.checked) picked.add(Number(t.value)); else picked.delete(Number(t.value)); sync(); }
      else if (t instanceof HTMLSelectElement && t.id === 'rv-q') {
        st.profile = t.value;
        (dlg.body.querySelector('#rv-prof') as HTMLElement).textContent = `Server profile: ${choices.find(c => c.value === t.value)?.profile || 'default'}`;
      }
    };
    dlg.body.onclick = e => {
      if (!(e.target instanceof Element)) return;
      if (e.target.closest('#rv-who') && cur.requestedByJfId) openPersonStats(env.backend, { name: cur.requestedBy || 'They', jellyfinId: cur.requestedByJfId });
      else if (e.target.closest('#rv-go') && !go.disabled) void decide(true);
      else if (e.target.closest('#rv-no')) void decide(false);
    };

    function fail(text: string): void {
      const msg = dlg.body.querySelector<HTMLElement>('#rvmsg') as HTMLElement;
      msg.hidden = false;
      msg.innerHTML = `${ic('warn').value}<span></span>`;
      (msg.lastElementChild as HTMLElement).textContent = text;
    }

    async function decide(yes: boolean): Promise<void> {
      (dlg.body.querySelector('#rvmsg') as HTMLElement).hidden = true;
      go.disabled = true; no.disabled = true;
      const label = go.innerHTML;
      if (yes) go.innerHTML = '<span class="spin sm" aria-hidden="true"></span>Approving…';
      try {
        if (yes) await env.backend.seerr.approveRequest(cur.id, reviewEdits(cur, picked, st.profile, profiles?.defaultId));
        else await env.backend.seerr.declineRequest(cur.id);
        env.toast(yes ? `Approved ${named}` : `Declined ${named}`);
        dlg.close();
        env.onDone();
      } catch (err) {
        go.innerHTML = label; no.disabled = false; sync();
        const info = explainRequestError(err);
        fail(info.reason === 'permission' ? 'Your account is not allowed to do that.' : info.reason === 'no-seasons' ? 'Keep at least one season.' : 'That did not work. Try again in a moment.');
      }
    }
  }
}
