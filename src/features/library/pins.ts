import { useSyncExternalStore } from 'react';
import type { MusicItem } from '../../core/music/types';

/**
 * Playlists pinned to the top of the playlist list (sidebar and Library), in the order
 * they were pinned. Kept on this device only. Liked Songs is always first, so it can't be
 * pinned.
 */
const KEY = 'malice.pinnedPlaylists';
export const MAX_PINS = 5;

/** The same playlist can arrive as `VL…` (browse) or bare; compare without the prefix. */
export const pinKey = (id: string) => id.replace(/^VL/u, '');

let pins: string[] = read();
const listeners = new Set<() => void>();

function read(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length < 200)
      .map(pinKey))].slice(0, MAX_PINS);
  } catch { return []; }
}

function save(next: string[]) {
  pins = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* preference only */ }
  for (const listener of listeners) listener();
}

export const getPins = (): readonly string[] => pins;

/** The list after a sync, held to the same limit. */
export function replacePins(next: string[]): void {
  const kept = [...new Set(next.map(pinKey))].slice(0, MAX_PINS);
  if (kept.join() !== pins.join()) save(kept);
}

export function isPinned(id: string): boolean { return pins.includes(pinKey(id)); }

/** Pin or unpin. `full` means five are pinned already and nothing changed. */
export function togglePin(id: string): 'pinned' | 'unpinned' | 'full' {
  const key = pinKey(id);
  if (key === 'LM') return 'unpinned';
  if (pins.includes(key)) { save(pins.filter((pin) => pin !== key)); return 'unpinned'; }
  if (pins.length >= MAX_PINS) return 'full';
  save([...pins, key]);
  return 'pinned';
}

/** Pinned playlists first, in pin order; the rest keep their order. */
export function withPinsFirst(items: MusicItem[], pinned: readonly string[] = pins): MusicItem[] {
  if (!pinned.length) return items;
  const rank = (item: MusicItem) => {
    const at = pinned.indexOf(pinKey(item.id));
    return at < 0 ? pinned.length : at;
  };
  return items.map((item, index) => ({ item, index })).sort((a, b) => rank(a.item) - rank(b.item) || a.index - b.index)
    .map(({ item }) => item);
}

export function usePins(): readonly string[] {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => pins, () => pins);
}

export function resetPinsForTests(): void { pins = read(); }
