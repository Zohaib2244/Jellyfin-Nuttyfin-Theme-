import { describe, expect, it, beforeEach } from 'vitest';
import { store } from '../src/lib/storage';
import { applyWatched, getWatchedMode, setWatchedMode, showSeenMark } from '../src/state/prefs';
import { guessLanguage, rankSubtitles, subtitleFormat } from '../src/pages/common/subfind';
import { notInLibrary } from '../src/pages/home/tiles/ask';
import { stamp } from '../src/pages/home/tiles/whatsnew';
import { utf8Base64 } from '../src/api/jellyfin';
import type { RemoteSubtitle } from '../src/api/types';
import type { DiscoverItem } from '../src/api/desk-types';

describe('watched films setting', () => {
  beforeEach(() => { store.remove('watched.recent'); store.remove('watched.explore'); });
  const film = { kind: 'movie', played: true };
  const fresh = { kind: 'movie', played: false };
  const show = { kind: 'series', played: true };
  it('defaults: Recently added marks, Explore removes', () => {
    expect(getWatchedMode('recent')).toBe('mark');
    expect(getWatchedMode('explore')).toBe('hide');
  });
  it('Remove leaves out watched films only, never shows', () => {
    expect(applyWatched([film, fresh, show], 'recent', 'hide')).toEqual([fresh, show]);
    expect(applyWatched([film, fresh], 'recent', 'keep')).toHaveLength(2);
  });
  it('Mark marks watched films only', () => {
    expect(showSeenMark(film, 'recent', 'mark')).toBe(true);
    expect(showSeenMark(film, 'recent', 'keep')).toBe(false);
    expect(showSeenMark(show, 'recent', 'mark')).toBe(false);
  });
  it('the two places are separate and saved', () => {
    setWatchedMode('explore', 'keep');
    expect(getWatchedMode('explore')).toBe('keep');
    expect(getWatchedMode('recent')).toBe('mark');
  });
});

describe('subtitles', () => {
  const r = (o: Partial<RemoteSubtitle>): RemoteSubtitle => ({ id: 'x', provider: 'p', name: 'n', language: 'eng', hashMatch: false, hearingImpaired: false, forced: false, machineTranslated: false, ...o });
  it('ranks exact-file matches first, machine translations last, then downloads', () => {
    const out = rankSubtitles([r({ id: 'a', downloads: 900 }), r({ id: 'b', machineTranslated: true, downloads: 5000 }), r({ id: 'c', hashMatch: true, downloads: 1 }), r({ id: 'd', downloads: 4000 })]);
    expect(out.map(x => x.id)).toEqual(['c', 'd', 'a', 'b']);
  });
  it('knows subtitle files by extension', () => {
    expect(subtitleFormat('Film.2019.en.SRT')).toBe('srt');
    expect(subtitleFormat('film.ass')).toBe('ass');
    expect(subtitleFormat('film.mkv')).toBeUndefined();
  });
  it('guesses the language from the file name', () => {
    expect(guessLanguage('Film.2019.es.srt')).toBe('spa');
    expect(guessLanguage('film.english.forced.srt')).toBe('eng');
    expect(guessLanguage('film.urd.srt')).toBe('urd');
    expect(guessLanguage('film.srt')).toBeUndefined();
  });
  it('base64 keeps accents (UTF-8)', () => {
    expect(atob(utf8Base64('é'))).toBe('Ã©');
  });
});

describe('home helpers', () => {
  it('New to request keeps only what is missing, once each', () => {
    const it = (tmdbId: number, o: Partial<DiscoverItem> = {}): DiscoverItem => ({ tmdbId, mediaType: 'movie', title: String(tmdbId), ...o });
    const out = notInLibrary([it(1), it(2, { state: 'available' }), it(3, { jellyfinId: 'j' }), it(4, { jellyfinId: 'j', partial: true, mediaType: 'tv' }), it(1), it(5, { state: 'requested' })]);
    expect(out.map(x => x.tmdbId)).toEqual([1, 4, 5]);
  });
  it('arrival stamps are short', () => {
    const now = new Date('2026-12-05T20:00:00Z');
    expect(stamp('2026-12-05T10:00:00Z', now)).toBe('Today');
    expect(stamp('2026-12-04T10:00:00Z', now)).toBe('Yesterday');
    expect(stamp('2026-11-29T10:00:00Z', now)).toBe('6d');
    expect(stamp('2026-11-10T10:00:00Z', now)).toBe('4w');
    expect(stamp(undefined, now)).toBe('');
  });
});
