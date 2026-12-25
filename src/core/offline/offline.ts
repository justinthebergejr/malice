import { jellyfinItemFromTrackId } from '../library/ids';
import { normalizeTrack } from '../library/normalize';
import type { Track } from '../library/types';
import type { MusicItem } from '../music/types';

/**
 * Albums and playlists saved for offline listening. The audio lives in the media cache,
 * which never evicts these songs; this keeps what is needed to list and play them.
 */
export interface OfflineCollection { item: MusicItem; tracks: Track[]; savedAt: number }

const KEY = 'malice.offline';
export const MAX_OFFLINE_TRACKS = 1000;

let current: OfflineCollection[] | null = null;
const listeners = new Set<() => void>();

/** The song's file name in the cache, or null for local files (already on disk). */
export function cacheName(trackId: string): string | null {
  if (trackId.startsWith('yt:')) return trackId.slice(3);
  const jellyfin = trackId.startsWith('jf:') ? jellyfinItemFromTrackId(trackId) : null;
  return jellyfin ? `jf-${jellyfin}` : null;
}

export function getOffline(): OfflineCollection[] {
  if (current) return current;
  current = [];
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (Array.isArray(saved)) {
      current = saved.flatMap((raw: unknown) => {
        const value = raw as Partial<OfflineCollection> | null;
        if (!value?.item || typeof value.item.id !== 'string' || typeof value.item.title !== 'string' || !Array.isArray(value.tracks)
          || (value.item.kind !== 'album' && value.item.kind !== 'playlist')) return [];
        const tracks = value.tracks.map(normalizeTrack).filter((track): track is Track => track !== null);
        return tracks.length ? [{ item: value.item, tracks, savedAt: typeof value.savedAt === 'number' ? value.savedAt : 0 }] : [];
      });
    }
  } catch { /* start empty */ }
  return current;
}

/** False when there is no room left to remember it. */
function set(next: OfflineCollection[]): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { return false; }
  current = next;
  for (const listener of listeners) listener();
  return true;
}

const same = (a: string, b: string) => a.replace(/^VL/u, '') === b.replace(/^VL/u, '');

export function saveOffline(item: MusicItem, tracks: Track[]): boolean {
  const kept = tracks.filter((track) => cacheName(track.id)).slice(0, MAX_OFFLINE_TRACKS);
  return kept.length > 0 && set([{ item, tracks: kept, savedAt: Date.now() }, ...getOffline().filter((entry) => !same(entry.item.id, item.id))]);
}

/** Its songs become ordinary cache files again, removed when room is needed. */
export function removeOffline(id: string): void {
  set(getOffline().filter((entry) => !same(entry.item.id, id)));
}

export function isOffline(id: string): boolean {
  return getOffline().some((entry) => same(entry.item.id, id));
}

export function offlineIds(): string[] {
  return [...new Set(getOffline().flatMap((entry) => entry.tracks.map((track) => cacheName(track.id)).filter((name): name is string => name !== null)))];
}

export function subscribeOffline(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function resetOfflineForTests(): void { current = null; }
