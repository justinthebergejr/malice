import { useMemo } from 'react';
import { LocalIndex } from '../../core/search/localIndex';
import type { MusicItem } from '../../core/music/types';
import { useHistory } from '../history/useHistory';
import { useOffline } from '../offline/useOffline';
import { trackItem } from '../../core/music/types';
import type { LibrarySection, SectionState } from './useAccountLibrary';

/** An index of everything already on hand: the library, downloads and what was played. */
export function useLocalIndex(sections: Record<LibrarySection, SectionState>): LocalIndex {
  const history = useHistory();
  const offline = useOffline();
  const { playlists, songs, artists, albums } = sections;
  return useMemo(() => {
    const played: MusicItem[] = history.map((play) => play.item).reverse();
    const saved = offline.flatMap((entry) => entry.tracks.map(trackItem)).filter((item): item is MusicItem => item !== null);
    return new LocalIndex([...songs.items, ...artists.items, ...albums.items, ...playlists.items, ...saved, ...played]);
  }, [albums.items, artists.items, history, offline, playlists.items, songs.items]);
}
