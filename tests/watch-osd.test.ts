import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { seekOsd, speedOsd, splitClock, volumeOsd } from '../src/pages/watch/osd';

describe('volume card', () => {
  it('shows the level in percent with a bar', () => {
    expect(volumeOsd(0.8, false)).toMatchObject({ kind: 'volume', icon: 'vol', value: '80', unit: '%', level: 0.8 });
    expect(volumeOsd(0.3, false)).toMatchObject({ icon: 'vollow', value: '30' });
  });
  it('says Muted clearly, keeping the old level greyed', () => {
    const m = volumeOsd(0.7, true);
    expect(m).toMatchObject({ icon: 'mute', value: 'Muted', muted: true, level: 0.7 });
    expect(m.unit).toBeUndefined();
  });
  it('treats 0 as muted and clamps nonsense', () => {
    expect(volumeOsd(0, false)).toMatchObject({ value: 'Muted', muted: true });
    expect(volumeOsd(1.7, false)).toMatchObject({ value: '100', level: 1 });
    expect(volumeOsd(Number.NaN, false)).toMatchObject({ value: 'Muted' });
  });
});

describe('seek card', () => {
  it('adds up presses in the same direction while the card is up', () => {
    const a = seekOsd(10, null);
    expect(a).toMatchObject({ icon: 'ff', value: '+10', unit: 's', seconds: 10 });
    const b = seekOsd(10, a);
    expect(b).toMatchObject({ value: '+20', seconds: 20 });
  });
  it('starts again when the direction flips or another card was showing', () => {
    expect(seekOsd(-10, seekOsd(10, null))).toMatchObject({ icon: 'rw', value: '−10', seconds: -10 });
    expect(seekOsd(10, volumeOsd(0.5, false))).toMatchObject({ value: '+10' });
  });
});

describe('speed card and clock split', () => {
  it('names normal speed', () => {
    expect(speedOsd(1)).toMatchObject({ value: 'Normal' });
    expect(speedOsd(1.5)).toMatchObject({ value: '1.5', unit: '×' });
  });
  it('splits "12:41 am"', () => {
    expect(splitClock('12:41 am')).toEqual({ time: '12:41', ap: 'am' });
    expect(splitClock('9:05 PM')).toEqual({ time: '9:05', ap: 'pm' });
    expect(splitClock('21:05')).toEqual({ time: '21:05', ap: '' });
  });
});

describe('player chrome (6 Dec 2026)', () => {
  const ui = readFileSync('src/pages/watch/controls.ts', 'utf8');
  const css = readFileSync('src/pages/watch/watch.css', 'utf8');
  it('has no top-right time widget any more, and the end time lives in the control row', () => {
    expect(ui).not.toMatch(/class="pl-pause|pe-big|pe-left/);
    expect(css).not.toMatch(/\.pl-pause/);
    expect(ui).toMatch(/<div class="pl-ctl-r">\s*<p class="pl-ends"/);
  });
  it('the old centre flash is gone; the top-right card animates with transform and opacity only', () => {
    expect(ui).not.toMatch(/pl-flash/);
    expect(css).not.toMatch(/\.pl-flash/);
    const rule = /\.pl-osd \{[^}]*\}/.exec(css)?.[0] ?? '';
    expect(rule).toMatch(/top: calc\(18px/);
    expect(rule).toMatch(/right: var\(--pl-gut\)/);
    const transitions = [...css.matchAll(/\.pl-osd(?:\.on)? \{[^}]*transition: ([^;]+);/g)].map(m => m[1] ?? '');
    expect(transitions.length).toBeGreaterThan(0);
    for (const t of transitions) for (const part of t.split(',')) expect(part.trim().split(' ')[0]).toMatch(/^(opacity|transform|visibility)$/);
  });
  it('reduced motion makes the card instant', () => {
    const rm = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(rm).toMatch(/\.pl-osd, \.pl-osd\.on, \.po-bar i \{ transition: none !important; \}/);
  });
});
