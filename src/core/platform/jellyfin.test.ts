import { describe, expect, it } from 'vitest';
import { parseJellyfinPage } from './jellyfin';
import { musicTrack, trackItem } from '../music/types';
import { safeArtworkUrl } from '../library/artwork';
import { normalizeLibrary } from '../library/normalize';

const ID = '0123456789abcdef0123456789abcdef';

describe('Jellyfin items', () => {
  it('keeps valid items and drops anything without a Jellyfin ID', () => {
    const page = parseJellyfinPage({
      items: [
        { id: `jf-${ID}`, kind: 'song', title: 'Song', artist: 'A', album: 'R', durationSec: 200,
          artUrl: `jellyfin:image/${ID}`, artists: [{ name: 'A', id: `jf-${ID}` }, { name: 'B', id: 'UCxyz' }], albumId: `jf-${ID}` },
        { id: 'dQw4w9WgXcQ', kind: 'song', title: 'YouTube song' },
        { id: `jf-${ID}`, kind: 'movie', title: 'Film' },
      ],
      continuation: '100',
    });
    expect(page.items).toHaveLength(1);
    expect(page.items[0].artists).toEqual([{ name: 'A', id: `jf-${ID}` }]);
    expect(page.items[0].artUrl).toBe(`jellyfin:image/${ID}`);
    expect(page.continuation).toBe('100');
  });

  it('turns a song into a Jellyfin track and back', () => {
    const [item] = parseJellyfinPage({ items: [{ id: `jf-${ID}`, kind: 'song', title: 'Song', artist: 'A' }], continuation: null }).items;
    const track = musicTrack(item);
    expect(track.id).toBe(`jf:${ID}`);
    expect(track.source).toBe('jellyfin');
    expect(trackItem(track)?.id).toBe(`jf-${ID}`);
  });

  it('accepts only exact Jellyfin artwork references', () => {
    expect(safeArtworkUrl(`jellyfin:image/${ID}`)).toBe(`jellyfin:image/${ID}`);
    expect(safeArtworkUrl('jellyfin:image/../etc')).toBeNull();
    expect(safeArtworkUrl(`jellyfin:image/${ID}?x=1`)).toBeNull();
  });

  it('keeps saved Jellyfin tracks in the library only with a valid ID', () => {
    const library = normalizeLibrary({
      version: 1, playlists: [], settings: {},
      tracks: [
        { id: `jf:${ID}`, title: 'Kept', source: 'jellyfin', durationSec: 1 },
        { id: 'jf:nope', title: 'Dropped', source: 'jellyfin' },
      ],
    });
    expect(library.tracks.map((track) => track.title)).toEqual(['Kept']);
  });
});
