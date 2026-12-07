import { describe, expect, it } from 'vitest';
import type { UpdateInfo } from '../src/api/desk-types';
import { ApiError } from '../src/api/http';
import { updateFailure } from '../src/api/helper';
import {
  agoText, compareVersions, ERROR_GRACE_MS, friendlyNotes, idlePoll, isNewer, isWatchHash, parseVersion, phaseTitle, pillDecision, POLL_MS,
  pollStep, SLOW_POLL_MS, START_GRACE_MS, startPoll, tvShouldReload, updatePhase,
} from '../src/lib/update';

const info = (over: Partial<UpdateInfo> = {}, state: Partial<UpdateInfo['state']> = {}): UpdateInfo => ({
  enabled: true, deployed: 'v0.2.3', latest: { tag: 'v0.2.4', publishedAt: null, url: '' }, available: true,
  pending: [{ tag: 'v0.2.4', publishedAt: null, notes: 'feat: x' }], queued: false, stuck: false,
  state: { state: 'idle', target: null, message: '', startedAt: null, finishedAt: null, log: [], helperRestarting: false, ...state }, ...over,
});

describe('version comparison', () => {
  it('is semantic, not text order', () => {
    expect(parseVersion('v1.2.3')).toEqual([1, 2, 3]);
    expect(parseVersion('1.2.3')).toBeNull();
    expect(parseVersion('dev')).toBeNull();
    expect(compareVersions('v0.2.10', 'v0.2.9')).toBeGreaterThan(0);
    expect(compareVersions('v0.10.0', 'v0.9.9')).toBeGreaterThan(0);
    expect(compareVersions('v1.0.0', 'v1.0.0')).toBe(0);
    expect(compareVersions('dev', 'v1.0.0')).toBeNull();
    expect(isNewer('v0.2.4', 'v0.2.3')).toBe(true);
    expect(isNewer('v0.2.3', 'v0.2.4')).toBe(false);
    expect(isNewer('v0.2.4', 'dev')).toBe(false);
  });
});

describe('the "Nuttyfin was updated" pill', () => {
  const base = { isRelease: true, appVersion: 'v0.2.3', live: 'v0.2.4', onWatch: false, dismissed: null };
  it('shows for any other real version, never on dev builds or for garbage', () => {
    expect(pillDecision(base)).toBe('show');
    expect(pillDecision({ ...base, live: 'v0.2.2' })).toBe('show'); // a rollback is news too
    expect(pillDecision({ ...base, live: 'v0.2.3' })).toBe('none');
    expect(pillDecision({ ...base, live: null })).toBe('none');
    expect(pillDecision({ ...base, live: 'dev' })).toBe('none');
    expect(pillDecision({ ...base, live: '<script>' })).toBe('none');
    expect(pillDecision({ ...base, isRelease: false })).toBe('none');
  });
  it('holds during playback and stays away once dismissed for that version', () => {
    expect(pillDecision({ ...base, onWatch: true })).toBe('hold');
    expect(pillDecision({ ...base, dismissed: 'v0.2.4' })).toBe('none');
    expect(pillDecision({ ...base, dismissed: 'v0.2.4', live: 'v0.2.5' })).toBe('show');
  });
  it('knows the player route', () => {
    expect(isWatchHash('#/watch/abc')).toBe(true);
    expect(isWatchHash('#/watch?x=1')).toBe(true);
    expect(isWatchHash('#/watchlist')).toBe(false);
    expect(isWatchHash('#/')).toBe(false);
  });
  it('TV reloads at the next route change that is not the player', () => {
    const tv = { isRelease: true, appVersion: 'v0.2.3', live: 'v0.2.4' };
    expect(tvShouldReload({ ...tv, nextHash: '#/films' })).toBe(true);
    expect(tvShouldReload({ ...tv, nextHash: '#/watch/1' })).toBe(false);
    expect(tvShouldReload({ ...tv, live: 'v0.2.3', nextHash: '#/' })).toBe(false);
    expect(tvShouldReload({ ...tv, isRelease: false, nextHash: '#/' })).toBe(false);
  });
});

describe('Updates page phase', () => {
  const now = Date.parse('2026-12-07T12:00:00Z');
  const o = { appVersion: 'v0.2.3', watched: false, now };
  it('maps the helper answer to one phase', () => {
    expect(updatePhase(info({ enabled: false }), o)).toBe('off');
    expect(updatePhase(info(), o)).toBe('available');
    expect(updatePhase(info({ available: false, pending: [] }), o)).toBe('uptodate');
    expect(updatePhase(info({ queued: true }), o)).toBe('queued');
    expect(updatePhase(info({ queued: true, stuck: true }), o)).toBe('stuck');
    expect(updatePhase(info({}, { state: 'running', target: 'v0.2.4' }), o)).toBe('running');
  });
  it('a finished run is news while fresh or watched, and "Done" ends once this tab runs it', () => {
    const fresh = new Date(now - 5 * 60_000).toISOString();
    const old = new Date(now - 3 * 3600_000).toISOString();
    expect(updatePhase(info({ deployed: 'v0.2.4', available: false }, { state: 'ok', target: 'v0.2.4', finishedAt: fresh }), o)).toBe('ok');
    expect(updatePhase(info({ deployed: 'v0.2.4', available: false }, { state: 'ok', target: 'v0.2.4', finishedAt: old }), o)).toBe('uptodate');
    expect(updatePhase(info({ deployed: 'v0.2.4', available: false }, { state: 'ok', target: 'v0.2.4', finishedAt: old }), { ...o, watched: true })).toBe('ok');
    expect(updatePhase(info({ deployed: 'v0.2.4', available: false }, { state: 'ok', target: 'v0.2.4', finishedAt: fresh }), { ...o, appVersion: 'v0.2.4' })).toBe('uptodate');
    expect(updatePhase(info({}, { state: 'rolled-back', target: 'v0.2.4', finishedAt: fresh }), o)).toBe('rolled-back');
    expect(updatePhase(info({}, { state: 'failed', target: 'v0.2.4', finishedAt: old }), o)).toBe('available');
  });
  it('says each state in words', () => {
    expect(phaseTitle('queued', info())).toBe('Waiting for the updater…');
    expect(phaseTitle('running', info({}, { target: 'v0.2.4' }))).toBe('Installing v0.2.4…');
    expect(phaseTitle('ok', info())).toBe('Done');
    expect(phaseTitle('rolled-back', info({ deployed: 'v0.2.3' }, { target: 'v0.2.4' }))).toBe('Failed — rolled back to v0.2.3');
    expect(phaseTitle('uptodate', info())).toBe("You're up to date");
  });
});

describe('polling state machine', () => {
  it('polls every 2 s while queued or running and stops when it is over', () => {
    let s = startPoll(0);
    let st = pollStep(s, { ok: true, phase: 'queued' }, 100);
    expect(st.delayMs).toBe(POLL_MS);
    st = pollStep(st.state, { ok: true, phase: 'running' }, 2100);
    expect(st.delayMs).toBe(POLL_MS);
    st = pollStep(st.state, { ok: true, phase: 'ok' }, 30_000);
    expect(st.delayMs).toBeNull();
    expect(st.state.inRun).toBe(false);
    s = idlePoll();
    expect(pollStep(s, { ok: true, phase: 'available' }, 0).delayMs).toBeNull();
    expect(pollStep(s, { ok: true, phase: 'stuck' }, 0).delayMs).toBe(SLOW_POLL_MS);
  });
  it('keeps polling right after "Update now" even before the updater says running', () => {
    const s = startPoll(1000);
    expect(pollStep(s, { ok: true, phase: 'available' }, 3000).delayMs).toBe(POLL_MS);
    expect(pollStep(s, { ok: true, phase: 'available' }, 1000 + START_GRACE_MS + 1).delayMs).toBeNull();
  });
  it('stays quiet through helper errors during a run for 45 s, then says so and keeps trying', () => {
    let st = pollStep(startPoll(0), { ok: true, phase: 'running' }, 0);
    st = pollStep(st.state, { ok: false }, 10_000);
    expect(st).toMatchObject({ delayMs: POLL_MS, showError: false });
    st = pollStep(st.state, { ok: false }, 10_000 + ERROR_GRACE_MS - 1);
    expect(st.showError).toBe(false);
    st = pollStep(st.state, { ok: false }, 10_000 + ERROR_GRACE_MS + 1);
    expect(st).toMatchObject({ delayMs: SLOW_POLL_MS, showError: true });
    st = pollStep(st.state, { ok: true, phase: 'running' }, 60_000);
    expect(st.showError).toBe(false);
    expect(st.state.errorSince).toBeNull();
  });
  it('an error outside a run is shown at once, without polling', () => {
    expect(pollStep(idlePoll(), { ok: false }, 0)).toMatchObject({ delayMs: null, showError: true });
  });
});

describe('notes and helpers', () => {
  it('turns commit subjects into short sentences and drops housekeeping', () => {
    expect(friendlyNotes('feat(player): keep the time\nfix: no jump\nchore: bump deps\ndocs: readme')).toEqual(['Keep the time', 'No jump']);
    expect(friendlyNotes('chore: only this')).toEqual(['Only this']);
    expect(friendlyNotes('')).toEqual([]);
    expect(friendlyNotes('<img src=x onerror=alert(1)>')).toEqual(['<img src=x onerror=alert(1)>']); // escaped by html``, not here
  });
  it('ago text', () => {
    const now = Date.parse('2026-12-07T12:00:00Z');
    expect(agoText(now - 10_000, now)).toBe('just now');
    expect(agoText(now - 5 * 60_000, now)).toBe('5 min ago');
    expect(agoText(now - 3 * 3600_000, now)).toBe('3 h ago');
    expect(agoText(now - 2 * 864e5, now)).toBe('2 days ago');
    expect(agoText(null, now)).toBe('');
  });
  it('helper failures: 403 is remembered as forbidden, 404 or a static host is "off", the rest is retryable', () => {
    expect(updateFailure(new ApiError(403, 'forbidden', 'x'))).toEqual({ kind: 'forbidden' });
    expect(updateFailure(new ApiError(404, 'not-found', 'x'))).toEqual({ kind: 'off' });
    expect(updateFailure(new SyntaxError('Unexpected token <'))).toEqual({ kind: 'off' });
    expect(updateFailure(new ApiError(502, 'server', 'x', { message: 'Could not check GitHub for updates (GitHub answered 403)' })))
      .toEqual({ kind: 'error', message: 'Could not check GitHub for updates (GitHub answered 403)' });
    expect(updateFailure(new ApiError(0, 'network', 'x'))).toEqual({ kind: 'error', message: 'Could not reach the helper' });
  });
});
