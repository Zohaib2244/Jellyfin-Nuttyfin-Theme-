/**
 * Pure rules for the web app self-update (no DOM, unit-tested in tests/update.test.ts):
 *   - version comparison (vX.Y.Z, semantic, never as text)
 *   - the "Nuttyfin was updated" pill: when to show it, hold it (during playback) or, on TV, reload instead
 *   - what the owner's Updates page shows (the phase) and the polling state machine behind its live progress
 */
import type { UpdateInfo } from '../api/desk-types';

export type Semver = readonly [number, number, number];

export function parseVersion(v: unknown): Semver | null {
  const m = typeof v === 'string' ? /^v(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(v) : null;
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Negative when a is older than b; null when either is not a vX.Y.Z version ("dev", garbage). */
export function compareVersions(a: unknown, b: unknown): number | null {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return null;
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

export const isNewer = (a: unknown, b: unknown): boolean => (compareVersions(a, b) ?? 0) > 0;

/* ── "a new release went live" ── */

export const isWatchHash = (hash: string): boolean => /^#\/watch(?:[/?]|$)/.test(hash);

export interface PillInput {
  /** only release builds take part (dev builds never ask) */
  isRelease: boolean;
  appVersion: string;
  /** what /version.json says now (null: not fetched / unreadable) */
  live: string | null;
  /** on the player: never interrupt, hold the news until they leave */
  onWatch: boolean;
  /** the version the person already put the pill away for (this tab) */
  dismissed: string | null;
}
export type PillDecision = 'none' | 'hold' | 'show';

/** Any other real version counts (a rollback is news too); the same one, "dev" or garbage never does. */
export function pillDecision(i: PillInput): PillDecision {
  if (!i.isRelease || !i.live || i.live === i.appVersion || !parseVersion(i.live)) return 'none';
  if (i.dismissed === i.live) return 'none';
  return i.onWatch ? 'hold' : 'show';
}

/** TV: no pill. A newer build is picked up by reloading at the next route change that does not go to the player. */
export function tvShouldReload(i: { isRelease: boolean; appVersion: string; live: string | null; nextHash: string }): boolean {
  return pillDecision({ isRelease: i.isRelease, appVersion: i.appVersion, live: i.live, onWatch: isWatchHash(i.nextHash), dismissed: null }) === 'show';
}

/* ── the owner's Updates page ── */

export type UpdatePhase = 'off' | 'uptodate' | 'available' | 'queued' | 'stuck' | 'running' | 'ok' | 'failed' | 'rolled-back';
/** A finished run is news for this long after it ended (or for as long as this tab watched it). */
export const RESULT_FRESH_MS = 30 * 60_000;

export function updatePhase(info: UpdateInfo, o: { appVersion: string; watched: boolean; now: number }): UpdatePhase {
  if (!info.enabled) return 'off';
  if (info.queued) return info.stuck ? 'stuck' : 'queued';
  const st = info.state;
  if (st.state === 'running') return 'running';
  if (st.state !== 'idle') {
    const fin = Date.parse(st.finishedAt ?? '');
    const fresh = o.watched || (Number.isFinite(fin) && o.now - fin < RESULT_FRESH_MS);
    // "Done" until this tab runs the new build (after the reload it is just "up to date")
    if (fresh && !(st.state === 'ok' && st.target && st.target === o.appVersion)) return st.state;
  }
  return info.available ? 'available' : 'uptodate';
}

export function phaseTitle(phase: UpdatePhase, info: UpdateInfo): string {
  const target = info.state.target ?? info.queuedTag ?? info.latest?.tag ?? 'the update';
  switch (phase) {
    case 'queued': return 'Waiting for the updater…';
    case 'stuck': return "The updater didn't start";
    case 'running': return `Installing ${target}…`;
    case 'ok': return 'Done';
    case 'rolled-back': return `Failed — rolled back to ${info.deployed ?? info.state.target ?? 'the previous version'}`;
    case 'failed': return 'Failed';
    case 'available': return `${info.latest?.tag ?? 'An update'} is ready`;
    case 'uptodate': return "You're up to date";
    case 'off': return 'Updates are not set up';
  }
}

/* ── live progress: poll GET every 2 s while queued or running, quietly through the helper's own restart ── */

export const POLL_MS = 2000;
export const SLOW_POLL_MS = 5000;
/** helper errors this long into a run are normal (the updater restarts it); only after that say something */
export const ERROR_GRACE_MS = 45_000;
/** right after "Update now" the updater may already have taken request.json but not yet written "running" */
export const START_GRACE_MS = 15_000;

export interface PollState { inRun: boolean; runSince: number | null; errorSince: number | null }
export const idlePoll = (): PollState => ({ inRun: false, runSince: null, errorSince: null });
export const startPoll = (now: number): PollState => ({ inRun: true, runSince: now, errorSince: null });

export type PollEvent = { ok: true; phase: UpdatePhase } | { ok: false };
export interface PollStep { state: PollState; delayMs: number | null; showError: boolean }

export function pollStep(s: PollState, ev: PollEvent, now: number): PollStep {
  if (!ev.ok) {
    const errorSince = s.errorSince ?? now;
    if (!s.inRun) return { state: { ...s, errorSince }, delayMs: null, showError: true };
    const showError = now - errorSince > ERROR_GRACE_MS;
    return { state: { ...s, errorSince }, delayMs: showError ? SLOW_POLL_MS : POLL_MS, showError };
  }
  const base = { errorSince: null };
  if (ev.phase === 'queued' || ev.phase === 'running') return { state: { ...base, inRun: true, runSince: s.runSince ?? now }, delayMs: POLL_MS, showError: false };
  if (ev.phase === 'stuck') return { state: { ...base, inRun: true, runSince: s.runSince ?? now }, delayMs: SLOW_POLL_MS, showError: false };
  if (s.inRun && s.runSince != null && now - s.runSince < START_GRACE_MS && (ev.phase === 'available' || ev.phase === 'uptodate')) {
    return { state: { ...s, ...base }, delayMs: POLL_MS, showError: false };
  }
  return { state: { ...base, inRun: false, runSince: null }, delayMs: null, showError: false };
}

/** "3 min ago", "just now", "2 h ago", or a date. */
export function agoText(iso: string | number | null | undefined, now: number): string {
  const t = typeof iso === 'number' ? iso : Date.parse(iso ?? '');
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 14 ? `${d} day${d === 1 ? '' : 's'} ago` : new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Release notes are commit subjects ("feat(player): keep time"). Turn them into short sentences for the owner:
 * the type prefix goes, the first letter is capitalised, housekeeping lines (chore/ci/docs/test/build/style/refactor)
 * are left out unless nothing else is left. Returns plain text lines: the caller escapes them.
 */
export function friendlyNotes(notes: string): string[] {
  const all = notes.split('\n').map(l => l.trim()).filter(Boolean);
  const PREFIX = /^(feat|fix|perf|refactor|chore|docs|ci|test|tests|build|style|revert)(\([^)]{0,40}\))?!?:\s*/i;
  const HOUSE = /^(chore|ci|docs|test|tests|build|style|refactor)\b/i;
  const keep = all.filter(l => !HOUSE.test(l));
  return (keep.length ? keep : all).map(l => {
    const s = l.replace(PREFIX, '');
    return s ? s[0]!.toUpperCase() + s.slice(1) : l;
  });
}
