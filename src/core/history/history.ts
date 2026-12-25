import type { MusicItem } from '../music/types';
import { safeArtworkUrl } from '../library/artwork';

/**
 * Every song listened to, kept on this device: which song, when, and for how long. Songs
 * are stored once and plays point at them, so years of listening stay small.
 */
export interface Play { item: MusicItem; at: number; seconds: number }

const KEY = 'malice.history';
/** When history was last cleared, so sync doesn't bring older plays back. */
const CLEARED = 'malice.history.cleared';
const MAX_PLAYS = 20_000;
/** A play counts after 30 seconds, or half of a shorter song. */
const COUNTS_AFTER_SEC = 30;

interface Stored { songs: MusicItem[]; plays: [song: number, minute: number, seconds: number][] }

let plays: Play[] | null = null;
const listeners = new Set<() => void>();

function validSong(value: unknown): value is MusicItem {
  const item = value as Partial<MusicItem> | null;
  return Boolean(item) && typeof item === 'object' && item!.kind === 'song' && typeof item!.id === 'string' && /^[\w-]{1,160}$/u.test(item!.id)
    && typeof item!.title === 'string' && typeof item!.artist === 'string';
}

/** Plays from their stored form, dropping anything malformed. */
export function parseStored(raw: unknown): Play[] {
  try {
    const saved = raw as Partial<Stored> | null;
    if (!saved || !Array.isArray(saved.songs) || !Array.isArray(saved.plays)) return [];
    const songs = saved.songs.map((song) => (validSong(song) ? {
      ...song, album: song.album ?? null, durationSec: Number.isFinite(song.durationSec) ? song.durationSec : 0,
      artUrl: safeArtworkUrl(song.artUrl), available: true,
    } : null));
    return saved.plays.flatMap((entry) => {
      if (!Array.isArray(entry) || !entry.every(Number.isFinite)) return [];
      const item = songs[entry[0]];
      return item ? [{ item, at: entry[1] * 60_000, seconds: Math.max(0, entry[2]) }] : [];
    });
  } catch { return []; }
}

function read(): Play[] {
  try { return parseStored(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return []; }
}

/** Each song once, with plays pointing at it. */
export function storeForm(list: Play[]): Stored {
  const index = new Map<string, number>();
  const stored: Stored = { songs: [], plays: [] };
  for (const { item, at, seconds } of list) {
    let song = index.get(item.id);
    if (song === undefined) {
      song = stored.songs.length;
      index.set(item.id, song);
      stored.songs.push(item);
    }
    stored.plays.push([song, Math.floor(at / 60_000), Math.round(seconds)]);
  }
  return stored;
}

function write(list: Play[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(storeForm(list))); } catch { /* full: keep it for this run */ }
}

export function getHistory(): Play[] {
  plays ??= read();
  return plays;
}

export function countsAsPlay(seconds: number, durationSec: number): boolean {
  return seconds >= (durationSec > 0 ? Math.min(COUNTS_AFTER_SEC, durationSec / 2) : COUNTS_AFTER_SEC);
}

export function recordListen(item: MusicItem, seconds: number, at = Date.now()): void {
  if (!validSong(item) || !countsAsPlay(seconds, item.durationSec)) return;
  const kept: MusicItem = {
    id: item.id, kind: 'song', title: item.title, artist: item.artist, album: item.album ?? null, durationSec: item.durationSec,
    artUrl: item.artUrl ?? null, artists: item.artists, albumId: item.albumId ?? null, available: true,
  };
  plays = [...getHistory(), { item: kept, at, seconds }].slice(-MAX_PLAYS);
  write(plays);
  for (const listener of listeners) listener();
}

export function clearHistory(): void {
  plays = [];
  try { localStorage.removeItem(KEY); localStorage.setItem(CLEARED, String(Date.now())); } catch { /* nothing kept */ }
  for (const listener of listeners) listener();
}

export function historyClearedAt(): number {
  try { return Number(localStorage.getItem(CLEARED)) || 0; } catch { return 0; }
}

/** Plays merged from other devices. Nothing is written or announced when they are the same. */
export function replaceHistory(next: Play[], clearedAt: number): void {
  if (clearedAt > historyClearedAt()) { try { localStorage.setItem(CLEARED, String(clearedAt)); } catch { /* asked again next time */ } }
  const kept = next.slice(-MAX_PLAYS);
  if (JSON.stringify(storeForm(kept)) === JSON.stringify(storeForm(getHistory()))) return;
  plays = kept;
  write(kept);
  for (const listener of listeners) listener();
}

export function subscribeHistory(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Tests only. */
export function resetHistoryForTests(): void { plays = null; }
