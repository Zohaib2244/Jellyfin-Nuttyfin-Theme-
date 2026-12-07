/**
 * Browser storage wrappers that never throw (private windows, blocked storage, quota). Values are JSON.
 * If storage is unusable, reads fall back to an in-memory map so the app still works for the page's lifetime.
 * Keys are namespaced "nuttyfin.<name>".
 */
const PREFIX = 'nuttyfin.';
const OLD_PREFIX = 'nutfin.';

/** One-time move of keys saved before the rename ("nutfin.x" -> "nuttyfin.x"); never overwrites a newer value. */
export function migrateOldKeys(s: Storage | null): void {
  if (!s) return;
  try {
    const old: string[] = [];
    for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k?.startsWith(OLD_PREFIX)) old.push(k); }
    for (const k of old) {
      const next = PREFIX + k.slice(OLD_PREFIX.length);
      const v = s.getItem(k);
      if (v != null && s.getItem(next) == null) s.setItem(next, v);
      s.removeItem(k);
    }
  } catch { /* blocked storage: nothing to move */ }
}
function createStore(kind: 'localStorage' | 'sessionStorage') {
  const memory = new Map<string, string>();
  let migrated = false;

  function backing(): Storage | null {
    let s: Storage | null;
    try {
      s = typeof globalThis[kind] === 'undefined' ? null : globalThis[kind];
    } catch {
      return null;
    }
    if (!migrated) { migrated = true; migrateOldKeys(s); }
    return s;
  }

  function readRaw(key: string): string | null {
    const full = PREFIX + key;
    try {
      const s = backing();
      if (s) return s.getItem(full);
    } catch { /* fall through to memory */ }
    return memory.get(full) ?? null;
  }

  function writeRaw(key: string, value: string): void {
    const full = PREFIX + key;
    memory.set(full, value);
    try { backing()?.setItem(full, value); } catch { /* memory copy still holds it */ }
  }

  return {
    get<T>(key: string, fallback: T): T {
      const v = readRaw(key);
      if (v == null) return fallback;
      try { return JSON.parse(v) as T; } catch { return fallback; }
    },
    set<T>(key: string, value: T): void {
      try { writeRaw(key, JSON.stringify(value)); } catch { /* unserialisable: ignore */ }
    },
    remove(key: string): void {
      const full = PREFIX + key;
      memory.delete(full);
      try { backing()?.removeItem(full); } catch { /* ignore */ }
    },
    has(key: string): boolean {
      return readRaw(key) != null;
    },
  };
}

export const store = createStore('localStorage');
/** Tab-scoped storage for sign-ins that should end with the browser session. */
export const tabStore = createStore('sessionStorage');
