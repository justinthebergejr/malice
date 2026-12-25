import { describe, expect, it } from 'vitest';
import type { MusicItem } from '../music/types';
import { LocalIndex } from '../search/localIndex';
import { bestMatch, parsePlaylistFile } from './playlistFile';

const song = (id: string, title: string, artist: string, durationSec = 200): MusicItem => ({ id, kind: 'song', title, artist, album: null, durationSec, artUrl: null, available: true });

describe('playlist files', () => {
  it('reads a Spotify CSV with quotes, commas and duplicates', () => {
    const csv = '\uFEFF"Track Name","Artist Name(s)","Album Name","Track Duration (ms)"\r\n"Hello, ""World""","A;B","First",201500\r\n"Hello, ""World""","A;B","First",201500\r\n';
    expect(parsePlaylistFile(csv)).toEqual([{ title: 'Hello, "World"', artist: 'A', album: 'First', durationSec: 202 }]);
  });
  it('reads Apple Music text and plain lists', () => {
    expect(parsePlaylistFile('Name\tArtist\tAlbum\tTime\rSong\tSinger\tLP\t187\r')).toEqual([{ title: 'Song', artist: 'Singer', album: 'LP', durationSec: 187 }]);
    expect(parsePlaylistFile('1. Singer - Song\nnot a song\n')).toEqual([{ title: 'Song', artist: 'Singer', album: '', durationSec: 0 }]);
  });
  it('matches the right recording and refuses the wrong artist', () => {
    const wanted = { title: 'Song - Remastered 2011', artist: 'Beyoncé', album: '', durationSec: 200 };
    const results = [song('cover', 'Song', 'Someone Else'), song('live', 'Song', 'Beyonce', 320), song('right', 'Song (feat. X)', 'Beyonce', 201)];
    expect(bestMatch(wanted, results)?.id).toBe('right');
    expect(bestMatch(wanted, results.slice(0, 1))).toBeNull();
  });
});

describe('local index', () => {
  const index = new LocalIndex([song('1', 'Halo', 'Beyoncé'), song('2', 'Hallelujah', 'Jeff Buckley'), song('3', 'Say My Name', 'Halo Band'), song('1', 'Halo', 'Beyoncé')]);
  it('finds word starts across title and artist, exact titles first', () => {
    expect(index.size).toBe(3);
    expect(index.search('hal').map((item) => item.id)).toEqual(['1', '2', '3']);
    expect(index.search('halo beyonce').map((item) => item.id)).toEqual(['1']);
    expect(index.search('zzz')).toEqual([]);
    expect(index.search('  ')).toEqual([]);
  });
  it('answers within a few milliseconds across 50,000 songs', () => {
    const large = new LocalIndex(Array.from({ length: 50_000 }, (_, n) => song(String(n), `Song ${n} word${n % 977}`, `Artist ${n % 3000}`)));
    const started = performance.now();
    for (let n = 0; n < 20; n += 1) expect(large.search(`word${n} artist`, 20).length).toBeGreaterThan(0);
    expect((performance.now() - started) / 20).toBeLessThan(60);
  });
});
