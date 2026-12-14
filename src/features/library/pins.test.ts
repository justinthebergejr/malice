// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import type { MusicItem } from '../../core/music/types';
import { MAX_PINS, isPinned, resetPinsForTests, togglePin, withPinsFirst } from './pins';

const playlist = (id: string): MusicItem => ({ id, kind: 'playlist', title: id, artist: '', album: null, durationSec: 0, artUrl: null, available: true });

beforeEach(() => { localStorage.clear(); resetPinsForTests(); });

it('pins up to five playlists, in the order pinned, and puts them first', () => {
  for (let i = 0; i < MAX_PINS; i += 1) expect(togglePin(`PL${i}`)).toBe('pinned');
  expect(togglePin('PL9')).toBe('full');
  expect(isPinned('PL9')).toBe(false);
  const list = ['PLa', 'PL3', 'PLb', 'VLPL1'].map(playlist);
  expect(withPinsFirst(list).map((item) => item.id)).toEqual(['VLPL1', 'PL3', 'PLa', 'PLb']);
  expect(togglePin('VLPL3')).toBe('unpinned');
  expect(togglePin('PL9')).toBe('pinned');
});

it('keeps pins across reloads and never pins Liked Songs', () => {
  togglePin('PLkeep');
  resetPinsForTests();
  expect(isPinned('VLPLkeep')).toBe(true);
  expect(togglePin('LM')).toBe('unpinned');
  expect(isPinned('LM')).toBe(false);
});
