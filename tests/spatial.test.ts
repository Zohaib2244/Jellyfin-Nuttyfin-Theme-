import { describe, expect, it } from 'vitest';
import { dirOf, pickNext, type Box } from '../src/lib/spatial';

const b = (left: number, top: number, width = 100, height = 150): Box => ({ left, top, width, height });
// two rows of posters, a rail on the left, a button bar on top
const row1 = [b(200, 200), b(320, 200), b(440, 200)];
const row2 = [b(200, 400), b(320, 400), b(440, 400)];
const rail = b(20, 300, 60, 60);
const topBar = b(600, 40, 200, 50);
const all = [...row1, ...row2, rail, topBar];

describe('pickNext', () => {
  it('Right and Left stay in the row', () => {
    expect(pickNext(row1[0] as Box, 'right', all)).toBe(1);
    expect(pickNext(row1[2] as Box, 'left', all)).toBe(1);
    expect(pickNext(row2[1] as Box, 'right', all)).toBe(5);
  });
  it('Down and Up move between rows, keeping the column', () => {
    expect(pickNext(row1[1] as Box, 'down', all)).toBe(4);
    expect(pickNext(row2[2] as Box, 'up', all)).toBe(2);
  });
  it('Left from the first poster reaches the rail; Up from the top row reaches the top bar', () => {
    expect(pickNext(row1[0] as Box, 'left', all)).toBe(6);
    expect(pickNext(row1[2] as Box, 'up', all)).toBe(7);
  });
  it('nothing in that direction gives -1; empty boxes are skipped', () => {
    expect(pickNext(row2[2] as Box, 'right', all)).toBe(-1);
    expect(pickNext(row1[0] as Box, 'right', [b(320, 200, 0, 0)])).toBe(-1);
  });
  it('maps arrow keys only', () => {
    expect(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].map(dirOf)).toEqual(['up', 'down', 'left', 'right', null]);
  });
});
