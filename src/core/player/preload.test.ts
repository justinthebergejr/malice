// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import type { Track } from '../library/types';
import { spend, upcoming, usedToday } from './preload';

const track = (id: string, source: Track['source'] = 'youtube'): Track => ({
  id, title: id, artist: null, album: null, durationSec: 200, source, artUrl: null, filePath: null, addedAt: 0,
});
beforeEach(() => localStorage.clear());

it('picks the next songs in play order, without repeats or local files', () => {
  const queue = [track('a'), track('b'), track('c', 'local'), track('b'), track('d')];
  expect(upcoming(queue, 0, 'off', 4).map((t) => t.id)).toEqual(['b', 'd']);
  expect(upcoming(queue, 4, 'off', 2)).toEqual([]);
  expect(upcoming(queue, 4, 'all', 2).map((t) => t.id)).toEqual(['a', 'b']);
  expect(upcoming(queue, 0, 'one', 2)).toEqual([]);
  expect(upcoming(queue, 0, 'off', 0)).toEqual([]);
});

it('stops at the daily limit and starts again the next day', () => {
  const day = new Date(2026, 0, 1, 12);
  let count = 0;
  while (spend(track('a'), 100, day)) count += 1;
  expect(count).toBe(31);
  expect(usedToday(day)).toBeLessThanOrEqual(100 * 1024 * 1024);
  expect(usedToday(new Date(2026, 0, 2))).toBe(0);
  expect(spend(track('a'), 0, day)).toBe(true);
});
