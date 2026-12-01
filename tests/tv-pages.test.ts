import { describe, expect, it } from 'vitest';
import { playTarget } from '../src/tv/pages/title';

const ep = (season: number, episode: number, over: Record<string, unknown> = {}) => ({ id: `${season}x${episode}`, kind: 'episode', season, episode, missing: false, played: false, ...over }) as never;

describe('TV Play button for a show', () => {
  it('resumes the episode in progress first', () => {
    expect(playTarget([ep(1, 1, { played: true }), ep(1, 2, { progress: { percent: 40 } }), ep(1, 3)])).toMatchObject({ id: '1x2' });
  });
  it('else the first one not seen, skipping specials and missing episodes', () => {
    expect(playTarget([ep(0, 1), ep(1, 1, { played: true }), ep(1, 2, { missing: true }), ep(1, 3)])).toMatchObject({ id: '1x3' });
  });
  it('else the very first episode; nothing for an empty show', () => {
    expect(playTarget([ep(1, 1, { played: true }), ep(1, 2, { played: true })])).toMatchObject({ id: '1x1' });
    expect(playTarget([])).toBeUndefined();
  });
});

import { dayWord, moodsOfTheDay } from '../src/tv/pages/home';
import { requestLabel } from '../src/tv/pages/discover';

describe('TV home and request helpers', () => {
  it('three moods a day: two that change, plus Something short; no repeats', () => {
    for (const d of [0, 1, 2, 17, 365]) {
      const m = moodsOfTheDay(d);
      expect(m.map(x => x.key)).toContain('short');
      expect(new Set(m).size).toBe(m.length);
    }
    expect(moodsOfTheDay(1).map(m => m.key)).not.toEqual(moodsOfTheDay(2).map(m => m.key));
  });
  it('day words', () => {
    const now = new Date(2026, 11, 1, 20, 0);
    expect(dayWord(new Date(2026, 11, 1, 23, 0).toISOString(), now)).toBe('Today');
    expect(dayWord(new Date(2026, 11, 2, 9, 0).toISOString(), now)).toBe('Tomorrow');
    expect(dayWord(new Date(2026, 11, 4, 9, 0).toISOString(), now)).toBe('Friday');
  });
  it('request button text', () => {
    expect(requestLabel('movie', 0, 0, true)).toBe('Request this film');
    expect(requestLabel('tv', 5, 5, true)).toBe('Request the whole show');
    expect(requestLabel('tv', 3, 3, false)).toBe('Request all 3 missing seasons');
    expect(requestLabel('tv', 1, 3, false)).toBe('Request 1 season');
    expect(requestLabel('tv', 0, 3, false)).toBe('Pick a season');
  });
});
