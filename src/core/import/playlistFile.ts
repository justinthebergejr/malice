import { fold } from '../search/localIndex';
import type { MusicItem } from '../music/types';

/** A song named in an exported playlist file. */
export interface ImportedSong { title: string; artist: string; album: string; durationSec: number }
export const MAX_IMPORT = 1000;

/**
 * Reads a playlist export: CSV (Spotify, through Exportify or its own data download) or tab
 * separated text (Apple Music's "Export Playlist"). Plain lines are read as "Artist - Title".
 */
export function parsePlaylistFile(text: string): ImportedSong[] {
  const clean = text.replace(/^\uFEFF/u, '');
  const firstLine = clean.slice(0, clean.search(/[\r\n]|$/u));
  const tab = firstLine.includes('\t');
  const rows = parseRows(clean, tab ? '\t' : ',');
  const header = (rows[0] ?? []).map((cell) => fold(cell));
  const column = (...names: string[]) => header.findIndex((cell) => names.includes(cell));
  const title = column('track name', 'name', 'title', 'song', 'track');
  const artist = column('artist name s', 'artist name', 'artist', 'artists', 'artist names');
  if (title < 0 || artist < 0) {
    return unique(clean.split(/\r?\n/u).flatMap((line) => {
      const match = /^(?:\d+[.)]\s*)?(.+?)\s+[-–—]\s+(.+)$/u.exec(line.trim());
      return match ? [{ title: match[2], artist: match[1], album: '', durationSec: 0 }] : [];
    }));
  }
  const album = column('album name', 'album');
  const millis = column('track duration ms', 'duration ms');
  const seconds = column('time', 'duration');
  return unique(rows.slice(1).flatMap((row) => {
    const name = row[title]?.trim();
    if (!name) return [];
    const length = millis >= 0 ? Number(row[millis]) / 1000 : seconds >= 0 ? Number(row[seconds]) : 0;
    return [{ title: name, artist: (row[artist] ?? '').split(/[;,]/u)[0].trim(), album: album >= 0 ? (row[album] ?? '').trim() : '',
      durationSec: Number.isFinite(length) && length > 0 ? Math.round(length) : 0 }];
  }));
}

function unique(songs: ImportedSong[]): ImportedSong[] {
  const seen = new Set<string>();
  return songs.filter((song) => {
    const key = `${fold(song.title)}|${fold(song.artist)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, MAX_IMPORT);
}

/** Delimited rows, with quoted cells that may contain the delimiter, quotes and new lines. */
function parseRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const endRow = () => { row.push(cell); cell = ''; if (row.some(Boolean)) rows.push(row); row = []; };
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[at + 1] === '"') { cell += '"'; at += 1; } else quoted = false;
    } else if (char === '"' && cell === '') quoted = true;
    else if (char === delimiter) { row.push(cell); cell = ''; }
    else if (char === '\n' || char === '\r') endRow();
    else cell += char;
  }
  endRow();
  return rows;
}

/** Drops "(feat. …)", "- Remastered 2011" and the like, which differ between services. */
const plainTitle = (title: string) => fold(title.replace(/\s*[([](?:feat|ft|with)\.?\s[^)\]]*[)\]]/giu, '').replace(/\s+-\s+.*(?:remaster|version|edit|mono|stereo).*$/iu, ''));

/** The search result that is this song, or null when none is close enough. */
export function bestMatch(song: ImportedSong, results: MusicItem[]): MusicItem | null {
  const title = plainTitle(song.title);
  const artist = fold(song.artist);
  let best: { item: MusicItem; score: number } | null = null;
  for (const item of results) {
    if (item.kind !== 'song' || !item.available) continue;
    const found = plainTitle(item.title);
    const by = fold([item.artist, ...(item.artists ?? []).map((link) => link.name)].join(' '));
    let score = found === title ? 4 : found.startsWith(title) || title.startsWith(found) ? 2 : 0;
    if (!score || !found) continue;
    if (artist && ` ${by} `.includes(` ${artist} `)) score += 3;
    else if (artist) continue;
    if (song.durationSec && item.durationSec) {
      const off = Math.abs(song.durationSec - item.durationSec);
      score += off <= 3 ? 2 : off <= 10 ? 1 : off > 45 ? -3 : 0;
    }
    if (song.album && item.album && fold(song.album) === fold(item.album)) score += 1;
    if (!best || score > best.score) best = { item, score };
  }
  return best && best.score >= 4 ? best.item : null;
}
