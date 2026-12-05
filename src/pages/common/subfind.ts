/**
 * "Add subtitles": find subtitles online through the server's subtitle plugin (OpenSubtitles), or upload a file from
 * this device. Used by the Details page (Audio & subtitles card) and the player's subtitle sheet. The server stores the
 * file next to the video, so the new track shows up in every Jellyfin app, not only here.
 */
import { ApiError, type Backend } from '../../api';
import type { RemoteSubtitle, SubtitleUpload } from '../../api/types';
import { html, raw, type SafeHtml } from '../../lib/html';
import { store } from '../../lib/storage';
import { openDialog, type DialogHandle, type DialogOptions } from './dialog';
import { ic } from './icons';
import './subfind.css';

export const SUB_LANGS: ReadonlyArray<readonly [string, string]> = [
  ['eng', 'English'], ['ara', 'Arabic'], ['urd', 'Urdu'], ['hin', 'Hindi'], ['spa', 'Spanish'], ['fre', 'French'], ['ger', 'German'],
  ['ita', 'Italian'], ['por', 'Portuguese'], ['dut', 'Dutch'], ['tur', 'Turkish'], ['rus', 'Russian'], ['jpn', 'Japanese'],
  ['kor', 'Korean'], ['chi', 'Chinese'], ['per', 'Persian'], ['ben', 'Bengali'], ['ind', 'Indonesian'],
];
const LANG_KEY = 'subs.lang';
const FORMATS = ['srt', 'vtt', 'ass', 'ssa', 'sub'] as const;
const MAX_BYTES = 4 * 1024 * 1024;

/** Best first: made for this exact file, then human-made, then most downloaded. */
export function rankSubtitles(list: readonly RemoteSubtitle[]): RemoteSubtitle[] {
  return [...list].sort((a, b) =>
    Number(b.hashMatch) - Number(a.hashMatch)
    || Number(a.machineTranslated) - Number(b.machineTranslated)
    || Number(a.forced) - Number(b.forced)
    || (b.downloads ?? 0) - (a.downloads ?? 0));
}

/** "movie.en.srt" -> srt; anything else -> undefined. */
export function subtitleFormat(fileName: string): (typeof FORMATS)[number] | undefined {
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  return (FORMATS as readonly string[]).includes(ext) ? (ext as (typeof FORMATS)[number]) : undefined;
}

/** A language guessed from the file name ("Film.2019.es.srt", "film.english.srt"), else undefined. */
export function guessLanguage(fileName: string): string | undefined {
  const parts = fileName.toLowerCase().split(/[._\-\s]+/);
  const two: Record<string, string> = { en: 'eng', ar: 'ara', ur: 'urd', hi: 'hin', es: 'spa', fr: 'fre', de: 'ger', it: 'ita', pt: 'por', nl: 'dut', tr: 'tur', ru: 'rus', ja: 'jpn', ko: 'kor', zh: 'chi', fa: 'per', bn: 'ben', id: 'ind' };
  for (const p of parts.reverse()) {
    if (two[p]) return two[p];
    const hit = SUB_LANGS.find(([code, name]) => p === code || p === name.toLowerCase());
    if (hit) return hit[0];
  }
  return undefined;
}

/** Plain-language reason for a failed call. */
export function subError(e: unknown, what: 'search' | 'add'): string {
  if (e instanceof ApiError && (e.kind === 'forbidden' || e.kind === 'unauthorized')) return 'Your account is not allowed to add subtitles. Ask the owner to switch on "Allow subtitle management" for you in Jellyfin.';
  if (e instanceof ApiError && e.kind === 'network') return 'We could not reach the server. Check the connection and try again.';
  if (what === 'search') return 'The subtitle search did not answer. The subtitle site may be busy or over its daily limit; try again in a little while.';
  return 'The server could not save that subtitle. Try another one.';
}

export interface SubFindInput {
  backend: Backend;
  /** the playable item (a film or an episode, not a series) */
  itemId: string;
  /** shown in the heading */
  title: string;
  /** called after a subtitle was added; resolve once the caller has refreshed its track list */
  onAdded: (language: string) => Promise<void> | void;
  /** where the dialog should put focus back */
  returnFocus?: DialogOptions['returnFocus'];
  /** extra class on the backdrop (the player uses a dark one) */
  scrimClass?: string;
}

export function openSubFind(i: SubFindInput): DialogHandle {
  let lang = store.get<string>(LANG_KEY, 'eng');
  if (!SUB_LANGS.some(([c]) => c === lang)) lang = 'eng';
  let mode: 'find' | 'file' = 'find';
  let results: RemoteSubtitle[] | null = null;
  let searching: AbortController | null = null;
  let busy = false;

  const langOptions = (sel: string): SafeHtml => html`${SUB_LANGS.map(([c, n]) => html`<option value="${c}" ${c === sel ? raw('selected') : ''}>${n}</option>`)}`;

  const shell = html`<div class="sf">
    <h2 id="sfH">Add subtitles</h2>
    <p class="lead">${i.title}</p>
    <div class="sfseg" role="tablist" aria-label="How to add subtitles">
      <button type="button" role="tab" id="sfTabFind" aria-controls="sfFind" aria-selected="true" data-mode="find">${ic('search')}Find online</button>
      <button type="button" role="tab" id="sfTabFile" aria-controls="sfFile" aria-selected="false" tabindex="-1" data-mode="file">${ic('plus')}Upload a file</button>
    </div>
    <section id="sfFind" role="tabpanel" aria-labelledby="sfTabFind">
      <form class="sfrow" data-search>
        <label class="sfsel"><span class="sr">Language</span><select id="sfLang" data-autofocus>${langOptions(lang)}</select>${ic('down')}</label>
        <button class="btn primary sm" type="submit" data-go>${ic('search')}Search</button>
      </form>
      <div class="sfres" id="sfRes" aria-live="polite"><p class="sfnote">Pick a language and search. Results come from OpenSubtitles through the server.</p></div>
    </section>
    <section id="sfFile" role="tabpanel" aria-labelledby="sfTabFile" hidden>
      <label class="sfdrop" for="sfInput">
        <span class="sfdi">${ic('plus')}</span>
        <span><b id="sfFileName">Choose a subtitle file</b><small>SRT, VTT, ASS, SSA or SUB, up to 4 MB</small></span>
        <input id="sfInput" type="file" accept=".srt,.vtt,.ass,.ssa,.sub,text/plain">
      </label>
      <div class="sfrow">
        <label class="sfsel"><span class="sr">Language of the file</span><select id="sfFileLang">${langOptions(lang)}</select>${ic('down')}</label>
      </div>
      <label class="sfchk"><input type="checkbox" id="sfForced"><span>Only signs and foreign lines (forced)</span></label>
      <label class="sfchk"><input type="checkbox" id="sfHi"><span>Describes sounds too (for the hard of hearing)</span></label>
      <p class="sfmsg" id="sfFileMsg" role="alert" hidden></p>
      <div class="acts"><button class="btn primary" type="button" data-upload disabled>${ic('plus')}Add this file</button></div>
    </section>
  </div>`;

  const dlg = openDialog(shell, { label: 'Add subtitles', className: 'wide', returnFocus: i.returnFocus, scrimClass: i.scrimClass, canClose: () => !busy, onClose: () => searching?.abort() });
  const $ = <T extends HTMLElement>(sel: string): T => dlg.el.querySelector<T>(sel) as T;

  function setMode(m: 'find' | 'file', focus = false): void {
    mode = m;
    for (const t of dlg.el.querySelectorAll<HTMLElement>('[data-mode]')) {
      const on = t.dataset.mode === m;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      if (on && focus) t.focus();
    }
    $('#sfFind').hidden = m !== 'find';
    $('#sfFile').hidden = m !== 'file';
  }

  function row(r: RemoteSubtitle): SafeHtml {
    const tags = [
      r.hashMatch ? html`<span class="sft ok">${ic('check')}Made for this file</span>` : '',
      r.hearingImpaired ? html`<span class="sft">Sounds described</span>` : '',
      r.forced ? html`<span class="sft">Forced only</span>` : '',
      r.machineTranslated ? html`<span class="sft warn">Machine translated</span>` : '',
    ];
    const meta = [r.downloads ? `${r.downloads.toLocaleString()} downloads` : '', r.rating ? `rated ${r.rating.toFixed(1)}` : '', r.format?.toUpperCase() ?? '', r.frameRate ? `${r.frameRate} fps` : ''].filter(Boolean).join(' · ');
    return html`<li class="sfr"><div class="sfrt"><b title="${r.name}">${r.name || 'Untitled release'}</b><small>${meta}</small>${tags.some(Boolean) ? html`<span class="sftags">${tags}</span>` : ''}</div>
      <button class="btn sm" type="button" data-dl="${r.id}" aria-label="Add ${r.name || 'this subtitle'}">${ic('dl')}Add</button></li>`;
  }

  function paintResults(): void {
    const box = $('#sfRes');
    if (!results) return;
    if (!results.length) {
      box.innerHTML = html`<p class="sfnote">Nothing found in ${SUB_LANGS.find(([c]) => c === lang)?.[1] ?? 'that language'}. Try another language, or upload a file you already have.</p>`.value;
      return;
    }
    box.innerHTML = html`<p class="sfcount">${results.length} found · best match first</p><ul class="sfl">${results.slice(0, 30).map(row)}</ul>`.value;
  }

  async function search(): Promise<void> {
    lang = $<HTMLSelectElement>('#sfLang').value;
    store.set(LANG_KEY, lang);
    searching?.abort();
    const ac = new AbortController();
    searching = ac;
    const box = $('#sfRes');
    box.innerHTML = html`<div class="sfwait" role="status"><span class="pxload" aria-hidden="true"></span>Searching OpenSubtitles...</div>`.value;
    try {
      results = rankSubtitles(await i.backend.searchSubtitles(i.itemId, lang, ac.signal));
      if (searching === ac) paintResults();
    } catch (e) {
      if (ac.signal.aborted) return;
      box.innerHTML = html`<p class="sfmsg">${subError(e, 'search')}</p>`.value;
    }
  }

  async function finish(language: string, how: 'found' | 'file'): Promise<void> {
    await i.onAdded(language);
    const name = SUB_LANGS.find(([c]) => c === language)?.[1] ?? 'The';
    dlg.body.innerHTML = html`<div class="okview"><span class="sfok">${ic('check')}</span><h2 tabindex="-1" data-autofocus>Subtitles added</h2>
      <p>${name} subtitles ${how === 'file' ? 'from your file are' : 'are'} on the server now and switched on. They work in every Jellyfin app.</p>
      <div class="acts"><button class="btn primary" type="button" data-close>Done</button></div></div>`.value;
    dlg.body.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }

  async function download(btn: HTMLButtonElement, id: string): Promise<void> {
    if (busy) return;
    busy = true;
    const all = dlg.el.querySelectorAll<HTMLButtonElement>('[data-dl]');
    all.forEach(b => { b.disabled = true; });
    btn.innerHTML = html`<span class="pxload sm" aria-hidden="true"></span>Adding`.value;
    try {
      await i.backend.downloadSubtitle(i.itemId, id);
      busy = false;
      await finish(lang, 'found');
    } catch (e) {
      busy = false;
      all.forEach(b => { b.disabled = false; });
      btn.innerHTML = html`${ic('dl')}Add`.value;
      const li = btn.closest('li');
      li?.querySelector('.sfmsg')?.remove();
      li?.insertAdjacentHTML('beforeend', html`<p class="sfmsg" role="alert">${subError(e, 'add')}</p>`.value);
    }
  }

  let picked: { text: string; format: string } | null = null;
  async function readFile(f: File | undefined): Promise<void> {
    const msg = $('#sfFileMsg');
    const up = $<HTMLButtonElement>('[data-upload]');
    picked = null; up.disabled = true; msg.hidden = true;
    if (!f) return;
    $('#sfFileName').textContent = f.name;
    const format = subtitleFormat(f.name);
    const fail = (t: string): void => { msg.hidden = false; msg.textContent = t; };
    if (!format) { fail('That is not a subtitle file. Pick an .srt, .vtt, .ass, .ssa or .sub file.'); return; }
    if (f.size > MAX_BYTES) { fail('That file is too big for a subtitle (over 4 MB).'); return; }
    const text = await f.text();
    if (!text.trim()) { fail('That file is empty.'); return; }
    picked = { text, format };
    const g = guessLanguage(f.name);
    if (g) $<HTMLSelectElement>('#sfFileLang').value = g;
    if (/\b(forced)\b/i.test(f.name)) $<HTMLInputElement>('#sfForced').checked = true;
    if (/\b(sdh|hi|cc)\b/i.test(f.name.replace(/\.[^.]+$/, ''))) $<HTMLInputElement>('#sfHi').checked = true;
    up.disabled = false;
  }

  async function upload(): Promise<void> {
    if (!picked || busy) return;
    const up = $<HTMLButtonElement>('[data-upload]');
    const msg = $('#sfFileMsg');
    const f: SubtitleUpload = {
      language: $<HTMLSelectElement>('#sfFileLang').value, format: picked.format, text: picked.text,
      forced: $<HTMLInputElement>('#sfForced').checked, hearingImpaired: $<HTMLInputElement>('#sfHi').checked,
    };
    busy = true; up.disabled = true; msg.hidden = true;
    up.innerHTML = html`<span class="pxload sm" aria-hidden="true"></span>Adding`.value;
    try {
      await i.backend.uploadSubtitle(i.itemId, f);
      busy = false;
      store.set(LANG_KEY, f.language);
      await finish(f.language, 'file');
    } catch (e) {
      busy = false; up.disabled = false;
      up.innerHTML = html`${ic('plus')}Add this file`.value;
      msg.hidden = false; msg.textContent = subError(e, 'add');
    }
  }

  dlg.el.addEventListener('submit', e => { e.preventDefault(); void search(); });
  dlg.el.addEventListener('click', e => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const tab = t.closest<HTMLElement>('[data-mode]');
    if (tab) { setMode(tab.dataset.mode === 'file' ? 'file' : 'find'); return; }
    const dl = t.closest<HTMLButtonElement>('[data-dl]');
    if (dl?.dataset.dl) { void download(dl, dl.dataset.dl); return; }
    if (t.closest('[data-upload]')) void upload();
  });
  dlg.el.addEventListener('keydown', e => {
    const t = e.target as HTMLElement;
    if (!t.matches('[data-mode]') || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    setMode(mode === 'find' ? 'file' : 'find', true);
  });
  dlg.el.addEventListener('change', e => {
    const t = e.target;
    if (t instanceof HTMLInputElement && t.id === 'sfInput') void readFile(t.files?.[0]);
  });
  return dlg;
}
