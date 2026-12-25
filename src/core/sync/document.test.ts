import { expect, it } from 'vitest';
import type { Play } from '../history/history';
import { mergePlays, mergeRegisters, parseDocument, stamp } from './document';

const removable = (key: string) => !key.startsWith('set:');
const play = (id: string, at: number, seconds = 60): Play => ({
  at, seconds, item: { id, kind: 'song', title: id, artist: 'a', album: null, durationSec: 100, artUrl: null, available: true } as Play['item'],
});

it('a joining device takes what the others have, then its own changes win', () => {
  const first = stamp(null, { 'set:theme': 'light', 'smart:a': { name: 'A' } }, removable, true, 1000);
  const joined = mergeRegisters([stamp(null, { 'set:theme': 'dark', 'smart:b': { name: 'B' } }, removable, false, 2000), first]);
  expect(joined['set:theme'].value).toBe('light');
  expect(Object.keys(joined).sort()).toEqual(['set:theme', 'smart:a', 'smart:b']);
  const changed = stamp(joined, { 'set:theme': 'dark', 'smart:a': { name: 'A' }, 'smart:b': { name: 'B' } }, removable, false, 3000);
  expect(mergeRegisters([first, changed])['set:theme']).toEqual({ value: 'dark', at: 3000 });
});

it('carries removals, but not settings a device is not sharing', () => {
  const before = { 'set:eqOn': { value: true, at: 5 }, 'smart:a': { value: { name: 'A' }, at: 5 } };
  const next = stamp(before, {}, removable, false, 10);
  expect(next).toEqual({ 'set:eqOn': { value: true, at: 5 }, 'smart:a': { value: null, at: 10 } });
  expect(stamp(next, {}, removable, false, 20)).toEqual(next);
});

it('beats a clock that runs ahead, and settles ties the same way round', () => {
  expect(stamp({ 'set:a': { value: 1, at: 9000 } }, { 'set:a': 2 }, removable, false, 100)['set:a'].at).toBe(9001);
  const [x, y] = [{ 'set:a': { value: 1, at: 1 } }, { 'set:a': { value: 2, at: 1 } }];
  expect(mergeRegisters([x, y])).toEqual(mergeRegisters([y, x]));
});

it('keeps every play once and respects a cleared history', () => {
  const a = [play('one', 60_000), play('two', 240_000)];
  const b = [play('one', 61_000, 90), play('three', 120_000)];
  const merged = mergePlays([a, b], 0);
  expect(merged.map((entry) => [entry.item.id, entry.seconds])).toEqual([['one', 90], ['three', 60], ['two', 60]]);
  expect(mergePlays([b, a], 0)).toEqual(merged);
  expect(mergePlays([a, b], 200_000).map((entry) => entry.item.id)).toEqual(['two']);
});

it('refuses damaged documents and unknown keys', () => {
  const none = () => [];
  expect(parseDocument('{"v":2}', none)).toBeNull();
  expect(parseDocument('nope', none)).toBeNull();
  const parsed = parseDocument(JSON.stringify({ v: 1, registers: { 'set:theme': { value: 'dark', at: 1 }, '__proto__x': { value: 1, at: 1 }, 'set:x': { at: 'soon' } } }), none);
  expect(parsed?.registers).toEqual({ 'set:theme': { value: 'dark', at: 1 } });
});
