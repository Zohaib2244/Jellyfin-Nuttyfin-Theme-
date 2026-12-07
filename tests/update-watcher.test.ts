import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HelperApi, UpdateCheck } from '../src/api/desk-types';
import { createUpdateWatcher, updateBadge } from '../src/ui/update/watcher';

const helperWith = (answer: () => UpdateCheck) => {
  const updateStatus = vi.fn(async () => answer());
  const h = { available: async () => true, updateStatus, updateStart: vi.fn(async () => ({ ok: true as const })) } as unknown as HelperApi;
  return { h, updateStatus };
};
const owner = { id: 'o', name: 'Owner', isAdmin: true };
const member = { id: 'm', name: 'Mia', isAdmin: false };

beforeEach(() => {
  vi.useFakeTimers();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', globalThis);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('owner update watcher', () => {
  it('never asks for a member', async () => {
    const { h, updateStatus } = helperWith(() => ({ kind: 'forbidden' }));
    const w = createUpdateWatcher(h, 'v0.2.3');
    w.setUser(member as never);
    await vi.advanceTimersByTimeAsync(2 * 3600_000);
    expect(await w.check({ refresh: true })).toBeNull();
    expect(updateStatus).not.toHaveBeenCalled();
    expect((await w.start('v0.2.4')).ok).toBe(false);
  });

  it('checks the owner after sign-in and every 30 minutes, sending the build version', async () => {
    const info = { enabled: true, available: true, latest: { tag: 'v0.2.4' }, state: { state: 'idle' }, pending: [], queued: false } as never;
    const { h, updateStatus } = helperWith(() => ({ kind: 'ok', info }));
    const w = createUpdateWatcher(h, 'v0.2.3');
    const seen: unknown[] = [];
    w.subscribe(x => seen.push(x.info));
    w.setUser(owner as never);
    await vi.advanceTimersByTimeAsync(3100);
    expect(updateStatus).toHaveBeenCalledTimes(1);
    expect(updateStatus).toHaveBeenCalledWith({ current: 'v0.2.3', refresh: undefined });
    expect(w.info).toBe(info);
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(updateStatus).toHaveBeenCalledTimes(2);
    expect(updateBadge(w.info)).toEqual({ on: true, label: 'Update available · v0.2.4' });
    expect(seen.at(-1)).toBe(info);
  });

  it('a 403 is remembered: never asked again for that person', async () => {
    const { h, updateStatus } = helperWith(() => ({ kind: 'forbidden' }));
    const w = createUpdateWatcher(h, undefined);
    w.setUser(owner as never); // e.g. admin rights were taken away on the server
    await vi.advanceTimersByTimeAsync(3100);
    expect(updateStatus).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3 * 3600_000);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(await w.check({ refresh: true })).toBeNull();
    expect(updateStatus).toHaveBeenCalledTimes(1);
    expect(w.enabled).toBe(false);
  });
});
