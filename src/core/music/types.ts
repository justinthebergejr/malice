import type { ArtistLink, Track } from '../library/types';
import { isJellyfinTrackId, jellyfinTrackId, youtubeTrackId } from '../library/ids';

export type SearchKind = 'songs' | 'artists' | 'albums' | 'playlists' | 'videos';
export type CollectionKind = 'album' | 'playlist';
export type LibraryKind = 'playlists' | 'artists' | 'albums';
export interface MusicItem {
  id: string;
  kind: 'song' | 'artist' | CollectionKind;
  title: string;
  artist: string;
  album: string | null;
  durationSec: number;
  artUrl: string | null;
  /** Short secondary metadata: an album's year or a song's play count. */
  detail?: string | null;
  /** Linked artists in display order; `artist` keeps the full display text. */
  artists?: ArtistLink[];
  albumId?: string | null;
  available: boolean;
}
export interface MusicArtist {
  id: string;
  name: string;
  description: string | null;
  subscribers: string | null;
  artUrl: string | null;
  songsPlaylist: string | null;
  songs: MusicItem[];
  albums: MusicItem[];
  singles: MusicItem[];
  /** A channel's own playlists, or an artist's Playlists shelf. */
  playlists: MusicItem[];
  /** The artist's Mix (radio) playlist id. */
  mix?: string | null;
  /** "1.2M monthly audience", shown under the name. */
  audience?: string | null;
  /** Music videos, live performances, playlists featuring the artist, and similar artists. */
  videos?: MusicItem[];
  live?: MusicItem[];
  featured?: MusicItem[];
  similar?: MusicItem[];
  /** A YouTube Music artist page, or an ordinary YouTube channel. */
  kind: 'artist' | 'channel';
  /** YouTube's badge: official artist channel, or verified. */
  verified: 'artist' | 'verified' | null;
  /** Whether the signed-in account follows the artist; null when unknown or signed out. */
  subscribed: boolean | null;
}
export interface HomeChip { title: string; params: string }
export interface HomeShelf { title: string; strapline: string | null; layout: 'list' | 'cards'; items: MusicItem[] }
export interface MusicHome { chips: HomeChip[]; shelves: HomeShelf[]; continuation: string | null }
export interface PlaylistHeader {
  title: string | null;
  description: string | null;
  privacy: 'PUBLIC' | 'UNLISTED' | 'PRIVATE' | null;
  /** The signed-in account can edit this playlist. */
  owned: boolean;
  /** Albums only: kind, release year, full release date and copyright line, when shown. */
  category?: 'Album' | 'Single' | 'EP';
  year?: string;
  released?: string;
  copyright?: string;
  /** Albums only: the artists, linkable. */
  artists?: ArtistLink[];
}
export interface MusicPage {
  items: MusicItem[];
  continuation: string | null;
  /** A playlist's own details, on its first page when signed in. */
  header?: PlaylistHeader | null;
  /** Row IDs for removing songs from the account's own playlist, aligned with `items`. */
  setVideoIds?: string[] | null;
}

/** Browsing is metadata-only. Audio is resolved lazily by the existing player. */
/** The Music item for a YouTube track (for menus about the song playing); null for local files. */
export function trackItem(track: Track): MusicItem | null {
  const jellyfin = track.source === 'jellyfin' && isJellyfinTrackId(track.id);
  if (!jellyfin && (track.source !== 'youtube' || !track.id.startsWith('yt:'))) return null;
  return {
    id: jellyfin ? `jf-${track.id.slice(3)}` : track.id.slice(3), kind: 'song', title: track.title, artist: track.artist ?? '', album: track.album,
    durationSec: track.durationSec, artUrl: track.artUrl, artists: track.artists ?? [], albumId: track.albumId ?? null,
    detail: track.plays ?? null, available: true,
  };
}

export function musicTrack(item: MusicItem): Track {
  if (item.kind === 'song' && item.available && /^jf-[0-9a-f]{32}$/u.test(item.id)) {
    return {
      id: jellyfinTrackId(item.id.slice(3)), title: item.title, artist: item.artist || null,
      album: item.album, durationSec: item.durationSec, artUrl: item.artUrl,
      source: 'jellyfin', filePath: null, addedAt: Date.now(),
      artists: item.artists ?? [], albumId: item.albumId ?? null, plays: null,
    };
  }
  if (item.kind !== 'song' || !item.available || !/^[\w-]{11}$/u.test(item.id)) {
    throw new Error('Track unavailable');
  }
  return {
    id: youtubeTrackId(item.id), title: item.title, artist: item.artist || null,
    album: item.album, durationSec: item.durationSec, artUrl: item.artUrl,
    source: 'youtube', filePath: null, addedAt: Date.now(),
    artists: item.artists ?? [], albumId: item.albumId ?? null,
    // Song rows use `detail` for the play count; a year or anything else is not one.
    plays: item.detail && /^[\d.,]+[KMB]?$/u.test(item.detail) ? item.detail : null,
  };
}
