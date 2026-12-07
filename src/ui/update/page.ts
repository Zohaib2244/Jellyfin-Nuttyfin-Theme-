/**
 * The owner's "Updates" page inside the account menu: what runs, what is new, "Update now" (with a confirm step in the
 * page), then live progress. Polls every 2 s while queued or running and stays quiet through the helper's own restart
 * (rules in src/lib/update.ts). Re-renders only when the markup changes, keeping focus and the log's open state.
 */
import type { UpdateCheck, UpdateInfo } from '../../api/desk-types';
import { html, raw, setHtml, type SafeHtml } from '../../lib/html';
import { agoText, friendlyNotes, idlePoll, phaseTitle, pollStep, startPoll, updatePhase, type PollState, type UpdatePhase } from '../../lib/update';
import { icon, type IconName } from '../icons';
import type { UpdateWatcher } from './watcher';
import './update.css';

export interface UpdatesPage { show(): void; hide(): void }

const TONE: Record<UpdatePhase, { tone: string; ic: IconName }> = {
  off: { tone: 'warn', ic: 'info' }, uptodate: { tone: 'ok', ic: 'check' }, available: { tone: 'accent', ic: 'dl' },
  queued: { tone: 'run', ic: 'hourglass' }, stuck: { tone: 'warn', ic: 'info' }, running: { tone: 'run', ic: 'dl' },
  ok: { tone: 'ok', ic: 'check' }, failed: { tone: 'bad', ic: 'x' }, 'rolled-back': { tone: 'bad', ic: 'undo' },
};

export function mountUpdatesPage(root: HTMLElement, w: UpdateWatcher, o: { appVersion: string; appCommit: string; onDone(): void }): UpdatesPage {
  let shown = false;
  let confirm = false;
  let busy: '' | 'start' | 'check' = '';
  let notice = ''; // a one-off message from the last action (refused start, check failed)
  let showError = false;
  let watched = false;
  let doneFired = false;
  let logOpen = false;
  let poll: PollState = idlePoll();
  let timer = 0;
  let last = '';
  let lastPhase = '';
  let unsub: (() => void) | null = null;

  const phaseOf = (info: UpdateInfo): UpdatePhase => updatePhase(info, { appVersion: o.appVersion, watched, now: Date.now() });

  function view(): SafeHtml {
    const info = w.info;
    const now = Date.now();
    const you = html`<div class="up-ver">
        <div><small>You're on</small><b>${o.appVersion}</b>${o.appCommit ? html`<code title="Commit">${o.appCommit.slice(0, 7)}</code>` : ''}</div>
        ${info?.latest ? html`<div><small>Latest</small><b>${info.latest.tag}</b>${info.latest.publishedAt ? html`<span>${agoText(info.latest.publishedAt, now)}</span>` : ''}</div>` : ''}
      </div>
      ${info?.deployed && info.deployed !== o.appVersion ? html`<p class="pm-note sm up-srv">The server has ${info.deployed}${o.appVersion === 'dev' ? ' (this tab runs a local build)' : ''}.</p>` : ''}`;

    if (!info) {
      const waiting = busy === 'check' || (!notice && !w.checkedAt);
      return html`${you}
        <div class="up-st" data-tone="${waiting ? 'run' : 'warn'}" role="status">${icon(waiting ? 'hourglass' : 'info')}<div><b>${waiting ? 'Checking for updates…' : "Couldn't check for updates"}</b>${!waiting ? html`<span>${notice || 'The helper did not answer.'}</span>` : ''}</div></div>
        ${foot(now)}`;
    }

    const phase = phaseOf(info);
    const t = TONE[phase];
    const tag = info.latest?.tag ?? '';
    let detail: SafeHtml | string = '';
    if (phase === 'off') detail = html`${info.reason ?? "The updater isn't installed on the server yet"}. Setup steps: <code>deploy/updater/SETUP.md</code>.`;
    else if (phase === 'stuck') detail = html`It has been waiting for over a minute. Check that <code>nuttyfin-update.path</code> is enabled (see <code>deploy/updater/SETUP.md</code>).`;
    else if (phase === 'queued') detail = `${info.queuedTag ?? tag} is queued.`;
    else if (phase === 'running') {
      // the current step (the newest log line) says more than a message that repeats the title
      const step = info.state.log[info.state.log.length - 1] ?? '';
      const msg = info.state.message && !phaseTitle(phase, info).startsWith(info.state.message.replace(/[.…]+$/, '')) ? info.state.message : '';
      detail = info.state.helperRestarting ? 'Restarting the helper. This page may lose touch for a few seconds.' : msg || step;
    }
    else if (phase === 'ok') detail = info.state.message || `${info.state.target ?? tag} is installed.`;
    else if (phase === 'failed' || phase === 'rolled-back') detail = info.state.message;
    else if (phase === 'uptodate') detail = info.checkedAt ? `Checked ${agoText(info.checkedAt, now)}.` : '';
    else if (phase === 'available') detail = info.pending.length > 1 ? `${info.pending.length} releases since yours.` : '';

    const isNew = phase !== lastPhase;
    lastPhase = phase;
    const st = html`<div class="up-st" data-tone="${t.tone}" ${isNew ? raw('data-new') : ''} role="status">${icon(t.ic)}<div><b>${phaseTitle(phase, info)}</b>${detail ? html`<span>${detail}</span>` : ''}</div></div>`;
    const err = showError ? html`<p class="up-err" role="alert">Lost touch with the helper for a while. Still trying…</p>` : '';
    const stale = info.stale ? html`<p class="pm-note sm">GitHub did not answer, so this is the list from ${agoText(info.checkedAt ?? null, now) || 'earlier'}.</p>` : '';
    const canInstall = info.enabled && info.available && !!tag && (phase === 'available' || phase === 'failed' || phase === 'rolled-back');

    let actions: SafeHtml | string = '';
    if (phase === 'ok' && info.state.target && info.state.target !== o.appVersion) {
      actions = html`<button type="button" class="up-btn" data-act="reload">${icon('undo', 'flip')}Reload to use ${info.state.target}</button>`;
    } else if (canInstall && !confirm) {
      actions = html`<button type="button" class="up-btn" data-act="ask">${icon('dl')}${phase === 'available' ? 'Update now' : `Try ${tag} again`}</button>`;
    } else if (canInstall && confirm) {
      actions = html`<div class="up-confirm" role="group" aria-labelledby="up-cq">
          <p id="up-cq"><b>Install ${tag} now?</b> Nuttyfin restarts for a moment. People watching keep playing, and their app picks up the new version when they leave the player.</p>
          <div class="up-row"><button type="button" class="up-btn" data-act="go" ${busy === 'start' ? raw('disabled aria-busy="true"') : ''}>${busy === 'start' ? 'Starting…' : `Install ${tag}`}</button><button type="button" class="up-btn2" data-act="cancel">Cancel</button></div>
        </div>`;
    }

    const showNotes = info.pending.length > 0 && phase !== 'ok';
    const notes = showNotes ? html`<section class="up-new" aria-label="What's new"><h3 class="pm-h">What's new</h3>${info.pending.map(r => {
      const lines = friendlyNotes(r.notes);
      return html`<div class="up-rel"><h4>${r.tag}${r.publishedAt ? html`<small>${agoText(r.publishedAt, now)}</small>` : ''}</h4>${lines.length ? html`<ul>${lines.map(l => html`<li>${l}</li>`)}</ul>` : html`<p class="pm-note sm">No notes.</p>`}</div>`;
    })}</section>` : '';

    const showLog = info.state.log.length > 0 && phase !== 'uptodate' && phase !== 'available' && phase !== 'off';
    const log = showLog ? html`<details class="up-log" ${logOpen || phase === 'failed' || phase === 'rolled-back' ? raw('open') : ''}><summary>Log <small>last ${info.state.log.length} lines</small></summary><pre>${info.state.log.join('\n')}</pre></details>` : '';

    return html`${you}${st}${err}${notice ? html`<p class="up-err" role="alert">${notice}</p>` : ''}${actions}${log}${notes}${stale}${foot(now)}`;
  }

  function foot(now: number): SafeHtml {
    const at = w.info?.checkedAt ? agoText(w.info.checkedAt, now) : w.checkedAt ? agoText(w.checkedAt, now) : '';
    return html`<p class="up-foot"><button type="button" class="up-quiet" data-act="refresh" ${busy === 'check' ? raw('disabled aria-busy="true"') : ''}>${icon('undo', 'flip')}${busy === 'check' ? 'Checking…' : 'Check again'}</button>${at ? html`<span>Checked ${at}</span>` : ''}</p>`;
  }

  function render(): void {
    if (!shown) return;
    const markup = view();
    if (markup.value === last) return;
    last = markup.value;
    const act = (document.activeElement as HTMLElement | null)?.closest?.<HTMLElement>('[data-act]')?.dataset.act ?? (root.contains(document.activeElement) && document.activeElement?.tagName === 'SUMMARY' ? 'summary' : null);
    setHtml(root, markup);
    const pre = root.querySelector<HTMLElement>('.up-log[open] pre');
    if (pre) pre.scrollTop = pre.scrollHeight; // the newest lines
    if (act) (act === 'summary' ? root.querySelector<HTMLElement>('.up-log summary') : root.querySelector<HTMLElement>(`[data-act="${act}"]`) ?? root.querySelector<HTMLElement>('[data-act]'))?.focus();
  }

  /* ── polling ── */
  const schedule = (ms: number | null): void => {
    clearTimeout(timer);
    timer = 0;
    if (ms != null && shown) timer = window.setTimeout(() => void tick(), ms);
  };

  const after = (r: UpdateCheck | null): void => {
    const now = Date.now();
    if (r?.kind === 'ok') {
      const phase = phaseOf(r.info);
      if (phase === 'queued' || phase === 'running' || phase === 'stuck') watched = true;
      const step = pollStep(poll, { ok: true, phase }, now);
      poll = step.state;
      showError = false;
      if (phase === 'ok' && watched && !doneFired) { doneFired = true; o.onDone(); }
      schedule(step.delayMs);
    } else if (r?.kind === 'error') {
      const step = pollStep(poll, { ok: false }, now);
      poll = step.state;
      showError = step.showError && poll.inRun;
      if (!poll.inRun) notice = r.message;
      schedule(step.delayMs);
    } else schedule(null);
    render();
  };

  async function tick(): Promise<void> {
    if (!shown) return;
    after(await w.check({ quiet: true }));
  }

  root.addEventListener('toggle', e => { if ((e.target as Element).matches('.up-log')) logOpen = (e.target as HTMLDetailsElement).open; }, true);
  root.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    if (act === 'ask') { confirm = true; notice = ''; render(); root.querySelector<HTMLElement>('[data-act="go"]')?.focus(); }
    else if (act === 'cancel') { confirm = false; render(); root.querySelector<HTMLElement>('[data-act="ask"]')?.focus(); }
    else if (act === 'reload') location.reload();
    else if (act === 'refresh') {
      busy = 'check'; notice = ''; render();
      void w.check({ refresh: true }).then(r => { busy = ''; if (r?.kind === 'error') notice = r.message; after(r); });
    } else if (act === 'go') {
      const tag = w.info?.latest?.tag;
      if (!tag) return;
      busy = 'start'; render();
      void w.start(tag).then(async res => {
        busy = '';
        confirm = false;
        if (res.ok) { watched = true; doneFired = false; poll = startPoll(Date.now()); notice = ''; }
        else notice = res.status === 409 ? 'An update is already queued or running.' : res.message;
        after(await w.check({ quiet: true }));
      });
    }
  });

  return {
    show() {
      if (shown) return;
      shown = true;
      last = '';
      lastPhase = '';
      unsub = w.subscribe(() => render());
      // fresh enough (a check in the last minute)? Use it, but still decide whether a run is under way.
      const fresh = !!w.info && Date.now() - w.checkedAt < 60_000;
      busy = w.info || fresh ? '' : 'check';
      render();
      if (fresh && w.info) after({ kind: 'ok', info: w.info });
      else void w.check({ quiet: true }).then(r => { busy = ''; after(r); });
    },
    hide() {
      shown = false;
      confirm = false;
      notice = '';
      schedule(null);
      unsub?.();
      unsub = null;
    },
  };
}
