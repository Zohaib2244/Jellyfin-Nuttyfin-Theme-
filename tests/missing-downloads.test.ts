import { describe, expect, it } from 'vitest';
import type { Backend } from '../src/api/backend';
import type { EpisodeDownload } from '../src/api/desk-types';
import type { Episode, Title } from '../src/api/types';
import { createMissing, isGap } from '../src/pages/details/missing';
import type { SeasonGroup } from '../src/pages/details/target';

const have = (episode: number): Episode => ({ id: `e${episode}`, kind: 'episode', name: `E${episode}`, season: 5, episode, played: false, imageTags: {} }) as unknown as Episode;
const groups: SeasonGroup[] = [{ number: 5, eps: [have(1)], watched: 0 } as unknown as SeasonGroup];
const show = { id: 'show', name: 'Turtles', providerIds: { Tmdb: '1' } } as unknown as Title;

function setup(queue: () => EpisodeDownload[] | null, owner = true) {
  const known = [1, 2, 3, 4].map(episode => ({ episode, name: `E${episode}`, airDate: '2017-01-01' }));
  const backend = {
    seerr: { detail: async () => ({ seasons: [] }), seasonEpisodes: async () => known },
    helper: { health: async () => ({ features: { episodeSearch: true } }), episodeStatus: async () => queue(), searchEpisodes: async (i: { episodes: number[] }) => ({ ok: true, episodes: i.episodes }) },
  } as unknown as Backend;
  const missing = createMissing({ backend, show, owner, library: () => groups });
  const season = () => missing.seasons(groups)[0]!;
  const gap = (n: number): Episode => season().eps.find(e => e.episode === n && isGap(e))!;
  return { missing, season, gap };
}

describe('missing episodes that are already in the downloader', () => {
  it('are counted and described by what they are doing, not as missing', async () => {
    const s = setup(() => [{ episode: 2, state: 'downloading', percent: 36, minutesLeft: 90 }, { episode: 3, state: 'stalled', percent: 0 }, { episode: 1, state: 'arrived' }]);
    await s.missing.load(5);
    expect(s.season()).toMatchObject({ coming: 1, stuck: 1, missing: 1 });
    expect(s.missing.download(s.gap(2))).toMatchObject({ kind: 'coming', tag: 'Downloading 36%', line: 'Downloading · 36% · 2 h left', percent: 36 });
    expect(s.missing.download(s.gap(3))).toMatchObject({ kind: 'stuck', tag: 'Stalled' });
    expect(s.missing.download(s.gap(4))).toBeUndefined();
  });
  it('are not offered for download again', async () => {
    const s = setup(() => [{ episode: 2, state: 'stalled' }]);
    await s.missing.load(5);
    expect(s.missing.panel(s.gap(2)).buttons).toEqual([{ action: 'all', label: 'Download 2 more missing', quiet: true }]);
    expect(s.missing.panel(s.gap(3)).buttons.map(b => b.label)).toEqual(['Download this episode', 'Download all 2 missing']);
  });
  it('notice when the queue moves, and keep what they knew if the helper stops answering', async () => {
    let now: EpisodeDownload[] | null = [{ episode: 2, state: 'downloading', percent: 10 }];
    const s = setup(() => now);
    await s.missing.load(5);
    expect(s.missing.active(5)).toBe(true);
    expect(await s.missing.refresh(5)).toBe(false);
    now = [{ episode: 2, state: 'downloading', percent: 40 }];
    expect(await s.missing.refresh(5)).toBe(true);
    now = null;
    expect(await s.missing.refresh(5)).toBe(false);
    expect(s.missing.download(s.gap(2))?.percent).toBe(40);
  });
});
