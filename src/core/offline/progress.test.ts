import { expect, it } from 'vitest';
import type { OfflineCollection } from './offline';
import { FinishWatch, progressOf, settled } from './progress';

const collection = (id: string, songs: string[]): OfflineCollection => ({
  item: { id, kind: 'playlist', title: id, artist: '', album: null, durationSec: 0, artUrl: null, available: true }, savedAt: 0,
  tracks: songs.map((song) => ({ id: `yt:${song}`, title: song, artist: null, album: null, durationSec: 1, source: 'youtube', artUrl: null, filePath: null, addedAt: 0 })),
});
const none = new Set<string>();

it('counts a song in two playlists once', () => {
  const both = [collection('A', ['a', 'b']), collection('B', ['b', 'c'])];
  expect(progressOf(both, new Set(['b']), new Set(['c']))).toEqual({ done: 1, failed: 1, total: 3 });
  expect(settled({ done: 1, failed: 1, total: 3 })).toBe(false);
});

it('announces a playlist once, when its last song arrives', () => {
  const watch = new FinishWatch();
  const lists = [collection('A', ['a', 'b'])];
  expect(watch.check(lists, none, none)).toEqual([]);
  expect(watch.check(lists, new Set(['a']), none)).toEqual([]);
  expect(watch.check(lists, new Set(['a', 'b']), none).map((entry) => entry.title)).toEqual(['A']);
  expect(watch.check(lists, new Set(['a', 'b']), none)).toEqual([]);
});

it('says nothing at launch for playlists that were already saved, or that only failed', () => {
  const watch = new FinishWatch();
  const lists = [collection('A', ['a']), collection('B', ['b'])];
  expect(watch.check(lists, new Set(['a']), none)).toEqual([]);
  expect(watch.check(lists, new Set(['a']), new Set(['b']))).toEqual([]);
});

it('finishes with songs that could not be saved', () => {
  const watch = new FinishWatch();
  const lists = [collection('A', ['a', 'b'])];
  watch.check(lists, none, new Set(['a']));
  expect(watch.check(lists, new Set(['b']), new Set(['a']))[0].progress).toEqual({ done: 1, failed: 1, total: 2 });
});
