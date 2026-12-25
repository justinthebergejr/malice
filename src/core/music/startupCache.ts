import type { HomeChip, HomeShelf, MusicItem } from './types';
import { safeArtworkUrl } from '../library/artwork';

/**
 * The last Home and library pages, shown at launch while fresh ones load. Titles and cover
 * addresses only, kept on this device; the account's pages are removed on sign-out.
 */
const KEYS = { home: 'malice.cache.home', library: 'malice.cache.library' } as const;
const MAX_SHELVES = 12;
const MAX_ITEMS = 100;
const KINDS = new Set(['song', 'album', 'playlist', 'artist']);

export interface CachedHome { signedIn: boolean; chips: HomeChip[]; shelves: HomeShelf[] }

function item(value: unknown): value is MusicItem {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<MusicItem>;
  return typeof entry.id === 'string' && /^[\w-]{1,160}$/u.test(entry.id) && KINDS.has(String(entry.kind))
    && typeof entry.title === 'string' && typeof entry.artist === 'string' && typeof entry.available === 'boolean'
    && typeof entry.durationSec === 'number' && Number.isFinite(entry.durationSec)
    && (entry.album === null || typeof entry.album === 'string');
}

function items(value: unknown): MusicItem[] {
  return Array.isArray(value)
    ? value.filter(item).slice(0, MAX_ITEMS).map((entry) => ({ ...entry, artUrl: safeArtworkUrl(entry.artUrl) })) : [];
}

function read(key: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch { return null; }
}

function write(key: string, value: unknown): void {
  // Over quota: an old page is worse than none.
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { remove(key); }
}

function remove(key: string): void {
  try { localStorage.removeItem(key); } catch { /* nothing kept */ }
}

export function readHome(): CachedHome | null {
  const saved = read(KEYS.home);
  if (!saved || !Array.isArray(saved.shelves)) return null;
  const shelves = saved.shelves.slice(0, MAX_SHELVES).flatMap((raw: unknown): HomeShelf[] => {
    const shelf = raw as Partial<HomeShelf> | null;
    if (!shelf || typeof shelf.title !== 'string') return [];
    const list = items(shelf.items);
    return list.length ? [{ title: shelf.title, strapline: typeof shelf.strapline === 'string' ? shelf.strapline : null,
      layout: shelf.layout === 'list' ? 'list' : 'cards', items: list }] : [];
  });
  const chips = Array.isArray(saved.chips) ? saved.chips.filter((chip): chip is HomeChip => Boolean(chip)
    && typeof chip.title === 'string' && typeof chip.params === 'string').slice(0, 30) : [];
  return shelves.length ? { signedIn: saved.signedIn === true, chips, shelves } : null;
}

export function writeHome(home: CachedHome): void {
  write(KEYS.home, { ...home, shelves: home.shelves.slice(0, MAX_SHELVES) });
}

export function readLibrary(section: string): MusicItem[] | null {
  const list = items(read(KEYS.library)?.[section]);
  return list.length ? list : null;
}

export function writeLibrary(section: string, list: MusicItem[]): void {
  write(KEYS.library, { ...read(KEYS.library), [section]: list.slice(0, MAX_ITEMS) });
}

/** Sign-out: nothing from the account stays behind. */
export function clearAccountPages(): void {
  remove(KEYS.library);
  if (readHome()?.signedIn) remove(KEYS.home);
}
