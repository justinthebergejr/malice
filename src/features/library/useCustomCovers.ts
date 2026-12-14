import { useSyncExternalStore } from 'react';
import { customCovers, subscribeCustomCovers } from '../../core/library/customCovers';
import type { MusicItem } from '../../core/music/types';

/** The covers the listener picked for playlists, live. */
export function useCustomCovers(): Readonly<Record<string, string>> {
  return useSyncExternalStore(subscribeCustomCovers, customCovers, customCovers);
}

/** A playlist's own cover if the listener picked one, else its YouTube Music art. */
export function artFor(item: Pick<MusicItem, 'id' | 'kind' | 'artUrl'>, covers: Readonly<Record<string, string>>): string | null {
  return item.kind === 'playlist' ? covers[item.id.replace(/^VL/u, '')] ?? item.artUrl : item.artUrl;
}
