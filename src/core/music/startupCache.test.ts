// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { clearAccountPages, readHome, readLibrary, writeHome, writeLibrary } from './startupCache';
import type { MusicItem } from './types';

const song: MusicItem = { id: 'abcdefghijk', kind: 'song', title: 'S', artist: 'A', album: null, durationSec: 10, artUrl: null, available: true };
const shelf = { title: 'Mixed for you', strapline: null, layout: 'cards' as const, items: [song] };

describe('startup cache', () => {
  beforeEach(() => localStorage.clear());

  it('returns the last home and library', () => {
    writeHome({ signedIn: true, chips: [{ title: 'Chill', params: 'x' }], shelves: [shelf] });
    writeLibrary('songs', [song]);
    expect(readHome()).toMatchObject({ signedIn: true, shelves: [{ title: 'Mixed for you' }] });
    expect(readLibrary('songs')).toHaveLength(1);
    expect(readLibrary('albums')).toBeNull();
  });

  it('removes the account\'s pages on sign-out and keeps a signed-out home', () => {
    writeHome({ signedIn: true, chips: [], shelves: [shelf] });
    writeLibrary('songs', [song]);
    clearAccountPages();
    expect(readHome()).toBeNull();
    expect(readLibrary('songs')).toBeNull();
    writeHome({ signedIn: false, chips: [], shelves: [shelf] });
    clearAccountPages();
    expect(readHome()).not.toBeNull();
  });

  it('drops malformed items and unsafe artwork', () => {
    localStorage.setItem('malice.cache.library', JSON.stringify({ songs: [{ id: 1 }, { ...song, artUrl: 'http://evil.tld/x.png' }] }));
    expect(readLibrary('songs')).toEqual([{ ...song, artUrl: null }]);
  });
});
