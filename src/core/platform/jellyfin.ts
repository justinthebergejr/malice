import { invoke } from './bridge';
import { safeArtworkUrl } from '../library/artwork';
import type { ArtistLink } from '../library/types';
import type { CollectionKind, MusicArtist, MusicItem, MusicPage } from '../music/types';

/**
 * The listener's Jellyfin server. Sign-in, the token and every request stay in Rust
 * (`jellyfin.rs`); this module only validates what comes back. Items use `jf-<id>` IDs so
 * the shared pages, menus and queue can tell them from YouTube Music items.
 */

export interface JellyfinStatus { server: string; serverName: string; user: string }
export type JellyfinBrowseKind = 'albums' | 'artists' | 'playlists' | 'songs';

const ITEM_ID = /^jf-[0-9a-f]{32}$/u;

export function isJellyfinItemId(id: string): boolean {
  return ITEM_ID.test(id);
}

export async function jellyfinStatus(): Promise<JellyfinStatus | null> {
  return parseStatus(await invoke<unknown>('jellyfin_status'));
}

export async function jellyfinSignIn(server: string, username: string, password: string): Promise<JellyfinStatus> {
  const status = parseStatus(await invoke<unknown>('jellyfin_sign_in', { server, username, password }));
  if (!status) throw new Error('Invalid Jellyfin response');
  return status;
}

export async function jellyfinSignOut(): Promise<void> {
  await invoke<void>('jellyfin_sign_out');
}

export async function jellyfinBrowse(kind: JellyfinBrowseKind, query: string | null, continuation: string | null = null): Promise<MusicPage> {
  return parseJellyfinPage(await guarded(() => invoke('jellyfin_browse', { kind, query, continuation })));
}

export async function jellyfinCollection(id: string, kind: CollectionKind, continuation: string | null = null): Promise<MusicPage> {
  if (!isJellyfinItemId(id)) throw new Error('Invalid Jellyfin item');
  return parseJellyfinPage(await guarded(() => invoke('jellyfin_collection', { id, kind, continuation })));
}

export async function jellyfinArtist(id: string): Promise<MusicArtist> {
  if (!isJellyfinItemId(id)) throw new Error('Invalid Jellyfin item');
  const raw = await guarded(() => invoke('jellyfin_artist', { id }));
  if (!raw || typeof raw !== 'object') throw new Error('Invalid Jellyfin response');
  const value = raw as Record<string, unknown>;
  if (typeof value.id !== 'string' || value.id !== id || typeof value.name !== 'string') throw new Error('Invalid Jellyfin response');
  const list = (field: unknown) => parseJellyfinPage({ items: field, continuation: null }).items;
  return {
    id, name: value.name.slice(0, 200),
    description: typeof value.description === 'string' ? value.description.slice(0, 4000) : null,
    subscribers: null, artUrl: safeArtworkUrl(value.artUrl), songsPlaylist: null,
    songs: list(value.songs).filter((item) => item.kind === 'song'),
    albums: list(value.albums).filter((item) => item.kind === 'album'),
    singles: [], playlists: [], kind: 'artist', verified: null, subscribed: null,
  };
}

// ---- Artwork ---------------------------------------------------------------------------

const MAX_IMAGES = 400;
const images = new Map<string, Promise<string | null>>();

/** A blob URL for a Jellyfin cover (cached), or null when it can't be read. */
export function jellyfinImageUrl(id: string): Promise<string | null> {
  const known = images.get(id);
  if (known) {
    // Most recently used last, so the oldest entry is the one dropped.
    images.delete(id);
    images.set(id, known);
    return known;
  }
  const request = invoke<ArrayBuffer>('jellyfin_image', { id, size: 600 })
    .then((bytes) => URL.createObjectURL(new Blob([bytes])))
    .catch(() => { images.delete(id); return null; });
  images.set(id, request);
  if (images.size > MAX_IMAGES) {
    const [oldest, url] = images.entries().next().value as [string, Promise<string | null>];
    images.delete(oldest);
    void url.then((value) => { if (value) URL.revokeObjectURL(value); });
  }
  return request;
}

// ---- Parsing ---------------------------------------------------------------------------

async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
    throw new Error(SAFE_ERRORS.has(message) || message.startsWith('Jellyfin HTTP ') ? message : 'Jellyfin unavailable');
  }
}

const SAFE_ERRORS = new Set([
  'Not connected', 'Sign-in expired', 'Jellyfin server unreachable', 'Jellyfin server moved; check the address',
  'Invalid Jellyfin response', 'Jellyfin response too large', 'Invalid Jellyfin item', 'Search must be 1–200 bytes',
]);

function parseStatus(raw: unknown): JellyfinStatus | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.server !== 'string' || typeof value.user !== 'string') return null;
  return {
    server: value.server.slice(0, 512), user: value.user.slice(0, 256),
    serverName: typeof value.serverName === 'string' ? value.serverName.slice(0, 256) : 'Jellyfin',
  };
}

export function parseJellyfinPage(raw: unknown): MusicPage {
  if (!raw || typeof raw !== 'object' || !('items' in raw) || !Array.isArray(raw.items) || raw.items.length > 200) {
    throw new Error('Invalid Jellyfin response');
  }
  const continuation = 'continuation' in raw && typeof raw.continuation === 'string' && /^\d{1,9}$/u.test(raw.continuation)
    ? raw.continuation : null;
  const items = raw.items.flatMap((value: unknown): MusicItem[] => {
    if (!value || typeof value !== 'object') return [];
    const item = value as Record<string, unknown>;
    if (typeof item.id !== 'string' || !isJellyfinItemId(item.id) || typeof item.title !== 'string'
      || !['song', 'album', 'playlist', 'artist'].includes(String(item.kind))) return [];
    const text = (field: unknown, max: number) => typeof field === 'string' ? field.slice(0, max) : null;
    const artists: ArtistLink[] = Array.isArray(item.artists) ? item.artists.slice(0, 8).flatMap((entry: unknown) => {
      const link = entry as Record<string, unknown> | null;
      return link && typeof link.name === 'string' && typeof link.id === 'string' && isJellyfinItemId(link.id)
        ? [{ name: link.name.slice(0, 200), id: link.id }] : [];
    }) : [];
    const albumId = typeof item.albumId === 'string' && isJellyfinItemId(item.albumId) ? item.albumId : null;
    return [{
      id: item.id, kind: item.kind as MusicItem['kind'], title: item.title.slice(0, 300),
      artist: text(item.artist, 300) ?? '', album: text(item.album, 300),
      durationSec: typeof item.durationSec === 'number' && Number.isFinite(item.durationSec) && item.durationSec > 0 ? item.durationSec : 0,
      artUrl: safeArtworkUrl(item.artUrl), detail: text(item.detail, 64), artists, albumId, available: true,
    }];
  });
  return { items, continuation };
}
