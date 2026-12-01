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
