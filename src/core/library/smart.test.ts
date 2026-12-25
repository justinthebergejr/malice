// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { clearHistory, countsAsPlay, getHistory, recordListen, resetHistoryForTests } from '../history/history';
import { computeStats } from '../history/stats';
import { runSmart, parseSmart, STARTERS } from './smart';
import type { MusicItem } from '../music/types';

const song = (id: string, artist = 'Artist'): MusicItem => ({ id, kind: 'song', title: id, artist, album: null, durationSec: 200, artUrl: null, available: true });
const now = new Date(2026, 5, 15, 12);
const daysAgo = (days: number) => now.getTime() - days * 86_400_000;
beforeEach(() => { localStorage.clear(); resetHistoryForTests(); });

describe('history', () => {
  it('counts a play after 30 seconds or half a short song, and survives a reload', () => {
    expect([countsAsPlay(29, 200), countsAsPlay(30, 200), countsAsPlay(10, 20), countsAsPlay(29, 0)]).toEqual([false, true, true, false]);
    recordListen(song('a'), 10, daysAgo(1));
    recordListen(song('a'), 100, daysAgo(1));
    recordListen(song('a'), 150, daysAgo(0));
    resetHistoryForTests();
    expect(getHistory().map((play) => [play.item.id, play.seconds])).toEqual([['a', 100], ['a', 150]]);
    clearHistory();
    resetHistoryForTests();
    expect(getHistory()).toEqual([]);
  });

  it('ranks songs and artists within the range', () => {
    recordListen(song('old', 'Z'), 200, daysAgo(40));
    recordListen(song('a', 'X • Album'), 60, daysAgo(2));
    recordListen(song('b', 'Y'), 60, daysAgo(1));
    recordListen(song('b', 'Y'), 60, daysAgo(1));
    const week = computeStats(getHistory(), 'week', now);
    expect(week.songs.map((entry) => [entry.item.id, entry.plays])).toEqual([['b', 2], ['a', 1]]);
    expect(week.artists.map((entry) => entry.name)).toEqual(['Y', 'X']);
    expect(week.bars).toHaveLength(7);
    expect(week.bars.reduce((sum, bar) => sum + bar.seconds, 0)).toBe(180);
    expect(computeStats(getHistory(), 'year', now).bars[4].seconds).toBe(200);
    expect(computeStats(getHistory(), 'all', now).plays).toBe(4);
  });
});

describe('smart playlists', () => {
  const history = [
    { item: song('hot'), at: daysAgo(1), seconds: 100 }, { item: song('hot'), at: daysAgo(2), seconds: 100 },
    { item: song('once'), at: daysAgo(3), seconds: 100 },
    ...[90, 91, 92].map((days) => ({ item: song('gone', 'Other'), at: daysAgo(days), seconds: 100 })),
  ];
  const ids = (id: string, liked: MusicItem[] = []) => runSmart(STARTERS.find((entry) => entry.id === id)!, history, liked, now.getTime()).map((item) => item.id);

  it('fills the built-in playlists', () => {
    expect(ids('on-repeat')).toEqual(['hot']);
    expect(ids('forgotten')).toEqual(['gone']);
    expect(ids('liked-unplayed', [song('hot'), song('new')])).toEqual(['new']);
  });

  it('filters by artist and keeps rules within bounds', () => {
    const rules = parseSmart({ id: 'x', name: ' Mine ', artist: 'other', limit: 99999, minPlays: -4 })!;
    expect(rules).toMatchObject({ name: 'Mine', limit: 500, minPlays: 0, from: 'any', sort: 'most' });
    expect(runSmart(rules, history, [], now.getTime()).map((item) => item.id)).toEqual(['gone']);
    expect(parseSmart({ id: 'bad id!', name: 'x' })).toBeNull();
  });
});
