import { describe, expect, it } from 'vitest';
import { migrateOldKeys } from '../src/lib/storage';

class Mem implements Storage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, v); }
}

describe('storage keys saved before the rename', () => {
  it('moves nutfin.* to nuttyfin.* once, keeps newer values and leaves other keys alone', () => {
    const s = new Mem();
    s.setItem('nutfin.auth', '"tok"'); s.setItem('nutfin.theme', '"dark"'); s.setItem('nuttyfin.theme', '"light"'); s.setItem('other', '1');
    migrateOldKeys(s);
    expect(s.getItem('nuttyfin.auth')).toBe('"tok"');
    expect(s.getItem('nuttyfin.theme')).toBe('"light"');
    expect(s.getItem('nutfin.auth')).toBeNull();
    expect(s.getItem('nutfin.theme')).toBeNull();
    expect(s.getItem('other')).toBe('1');
    migrateOldKeys(null);
  });
});
