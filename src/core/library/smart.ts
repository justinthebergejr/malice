import type { Play } from '../history/history';
import type { MusicItem } from '../music/types';

/** A playlist that fills itself from what was played and liked, by its rules. */
export interface SmartPlaylist {
  id: string;
  name: string;
  /** Songs to choose from: played here, liked, or both. */
  from: 'played' | 'liked' | 'any';
  artist: string;
  minPlays: number;
  /** Only songs played in the last N days; 0 is any time. */
  playedWithinDays: number;
  /** Only songs not played in the last N days; 0 is off. */
  notPlayedDays: number;
  sort: 'most' | 'recent' | 'least' | 'shuffle';
  limit: number;
}

const KEY = 'malice.smart';
const MAX = 50;
const DAY_MS = 86_400_000;
export const SMART_LIMITS = [25, 50, 100, 200] as const;

const base = { artist: '', minPlays: 0, playedWithinDays: 0, notPlayedDays: 0, limit: 50 };
export const STARTERS: SmartPlaylist[] = [
  { ...base, id: 'on-repeat', name: 'On repeat', from: 'played', minPlays: 2, playedWithinDays: 30, sort: 'most' },
  { ...base, id: 'forgotten', name: 'Forgotten favorites', from: 'played', minPlays: 3, notPlayedDays: 60, sort: 'most' },
  { ...base, id: 'liked-unplayed', name: 'Liked, not played lately', from: 'liked', notPlayedDays: 30, sort: 'shuffle' },
];

const number = (value: unknown, max: number) => typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(0, Math.round(value))) : 0;

export function parseSmart(raw: unknown): SmartPlaylist | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.id !== 'string' || !/^[\w-]{1,64}$/u.test(value.id) || typeof value.name !== 'string' || !value.name.trim()) return null;
  return {
    id: value.id, name: value.name.trim().slice(0, 80),
    from: value.from === 'played' || value.from === 'liked' ? value.from : 'any',
    artist: typeof value.artist === 'string' ? value.artist.trim().slice(0, 80) : '',
    minPlays: number(value.minPlays, 999), playedWithinDays: number(value.playedWithinDays, 3650), notPlayedDays: number(value.notPlayedDays, 3650),
    sort: value.sort === 'recent' || value.sort === 'least' || value.sort === 'shuffle' ? value.sort : 'most',
    limit: Math.max(1, number(value.limit, 500) || 50),
  };
}

let current: SmartPlaylist[] | null = null;
const listeners = new Set<() => void>();

export function getSmart(): SmartPlaylist[] {
  if (current) return current;
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    current = Array.isArray(saved) ? saved.map(parseSmart).filter((entry): entry is SmartPlaylist => entry !== null).slice(0, MAX) : STARTERS;
  } catch { current = STARTERS; }
  return current;
}

function set(next: SmartPlaylist[]): void {
  current = next.slice(0, MAX);
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* this run only */ }
  for (const listener of listeners) listener();
}

/** The list after a sync. */
export function replaceSmart(next: SmartPlaylist[]): void {
  if (JSON.stringify(next.slice(0, MAX)) !== JSON.stringify(getSmart())) set(next);
}

export function saveSmart(playlist: SmartPlaylist): void {
  const clean = parseSmart(playlist);
  if (!clean) return;
  const all = getSmart();
  set(all.some((entry) => entry.id === clean.id) ? all.map((entry) => (entry.id === clean.id ? clean : entry)) : [...all, clean]);
}

export function deleteSmart(id: string): void { set(getSmart().filter((entry) => entry.id !== id)); }

export function subscribeSmart(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function resetSmartForTests(): void { current = null; }

export function runSmart(rules: SmartPlaylist, history: Play[], liked: MusicItem[], now = Date.now(), random = Math.random): MusicItem[] {
  const songs = new Map<string, { item: MusicItem; plays: number; last: number; order: number }>();
  if (rules.from !== 'played') {
    liked.forEach((item, order) => { if (item.kind === 'song' && item.available) songs.set(item.id, { item, plays: 0, last: 0, order }); });
  }
  for (const { item, at } of history) {
    const known = songs.get(item.id);
    if (known) { known.plays += 1; known.last = Math.max(known.last, at); }
    else if (rules.from !== 'liked') songs.set(item.id, { item, plays: 1, last: at, order: songs.size });
  }
  const artist = rules.artist.toLocaleLowerCase();
  const found = [...songs.values()].filter(({ item, plays, last }) => plays >= rules.minPlays
    && (!artist || item.artist.toLocaleLowerCase().includes(artist))
    && (!rules.playedWithinDays || last >= now - rules.playedWithinDays * DAY_MS)
    && (!rules.notPlayedDays || last < now - rules.notPlayedDays * DAY_MS));
  if (rules.sort === 'shuffle') {
    for (let i = found.length - 1; i > 0; i -= 1) { const j = Math.floor(random() * (i + 1)); [found[i], found[j]] = [found[j], found[i]]; }
  } else {
    found.sort((a, b) => (rules.sort === 'recent' ? b.last - a.last : rules.sort === 'least' ? a.plays - b.plays : b.plays - a.plays)
      || b.last - a.last || a.order - b.order);
  }
  return found.slice(0, rules.limit).map(({ item }) => item);
}
