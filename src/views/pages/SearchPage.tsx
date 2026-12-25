import { useMemo, useState } from 'react';
import { searchMusic } from '../../core/platform/music';
import type { LocalIndex } from '../../core/search/localIndex';
import type { MusicPage, SearchKind } from '../../core/music/types';
import { useLoad } from '../../features/music/useLoad';
import type { SearchFilter, SearchSource } from '../../features/navigation/useNavigation';
import { jellyfinBrowse } from '../../core/platform/jellyfin';
import { CardGrid, MediaCard, Segmented, SelectMenu, Status, TrackList, subtitleFor } from '../media';

type Results = Partial<Record<SearchKind, MusicPage>> & { failed?: string };
const KINDS: SearchKind[] = ['songs', 'artists', 'albums', 'playlists'];
const MAX_LOADED = 800;

/** One page of results from the chosen source. YouTube only has videos. */
function searchIn(source: SearchSource, query: string, kind: SearchKind, cursor: string | null = null): Promise<MusicPage> {
  if (source === 'jellyfin' && kind !== 'videos') return jellyfinBrowse(kind, query, cursor);
  return searchMusic(query, source === 'youtube' ? 'videos' : kind, cursor);
}

export function SearchPage({ query, filter, onFilter, nativeAvailable, source, onSource, jellyfin, index }: {
  /** Songs, albums, artists and playlists already on hand, searched instantly. */
  index: LocalIndex;
  query: string; filter: SearchFilter; onFilter: (filter: SearchFilter) => void; nativeAvailable: boolean;
  source: SearchSource; onSource: (source: SearchSource) => void;
  /** Signed in to a Jellyfin server: offer it as a source. */
  jellyfin: boolean;
}) {
  const youtube = source === 'youtube';
  const key = nativeAvailable && query.trim() ? `${source}:${youtube ? 'videos' : filter}:${query.trim()}` : null;
  const { data, busy, error, retry, setData } = useLoad<Results>(key, async () => {
    if (youtube) return { videos: await searchIn(source, query.trim(), 'videos') };
    if (filter !== 'all') return { [filter]: await searchIn(source, query.trim(), filter) };
    const settled = await Promise.allSettled(KINDS.map((kind) => searchIn(source, query.trim(), kind)));
    const results: Results = {};
    settled.forEach((outcome, index) => {
      if (outcome.status === 'fulfilled') results[KINDS[index]] = outcome.value;
      else results.failed = outcome.reason instanceof Error ? outcome.reason.message : 'Music unavailable';
    });
    if (KINDS.every((kind) => !results[kind])) throw new Error(results.failed ?? 'Music unavailable');
    return results;
  });
  const [more, setMore] = useState(false);

  const loadMore = async (kind: SearchKind) => {
    const page = data?.[kind];
    if (!page?.continuation || more) return;
    const cursor = page.continuation;
    setMore(true);
    try {
      const next = await searchIn(source, query.trim(), kind, cursor);
      const seen = new Set(page.items.map((item) => item.id));
      const added = next.items.some((item) => !seen.has(item.id));
      const continuation = !next.items.length || !added || next.continuation === cursor ? null : next.continuation;
      setData({ ...data, [kind]: { items: [...page.items, ...next.items], continuation } });
    } catch { /* the button stays available to retry */ } finally {
      setMore(false);
    }
  };

  const songs = data?.songs?.items ?? [];
  const artists = data?.artists?.items ?? [];
  const albums = data?.albums?.items ?? [];
  const playlists = data?.playlists?.items ?? [];
  const videos = data?.videos?.items ?? [];
  const mine = useMemo(() => (source === 'music' && filter === 'all' ? index.search(query, 5) : []), [filter, index, query, source]);
  const nothing = !mine.length && data && !songs.length && !artists.length && !albums.length && !playlists.length && !videos.length;
  const skeleton = youtube || filter === 'songs' || filter === 'all' ? 'tracks' : filter === 'artists' ? 'round-cards' : 'cards';

  return (
    <div className="page">
      <header className="page-header"><h1>{query.trim() ? `“${query.trim()}”` : 'Search'}</h1></header>
      <div className="library-toolbar">
        {!youtube && <Segmented label="Search category" value={filter} onChange={onFilter} options={[
          { value: 'all', label: 'All' },
          { value: 'songs', label: 'Songs' },
          { value: 'artists', label: 'Artists' },
          { value: 'albums', label: 'Albums' },
          { value: 'playlists', label: 'Playlists' },
        ]} />}
        <div className="toolbar-end">
          <SelectMenu label="Source" value={source} onChange={onSource} options={[
            { value: 'music', label: 'YouTube Music' },
            { value: 'youtube', label: 'YouTube' },
            ...(jellyfin ? [{ value: 'jellyfin' as const, label: 'Jellyfin' }] : []),
          ]} />
        </div>
      </div>
      {mine.length > 0 && <section aria-labelledby="library-results">
        <div className="section-header"><h2 id="library-results">In your library</h2></div>
        <TrackList items={mine} label="In your library" numbered={false} />
      </section>}
      <Status busy={busy && !data} skeleton={skeleton} error={!nativeAvailable ? 'Desktop app required' : error}
        onRetry={nativeAvailable ? retry : undefined}
        empty={!query.trim() ? 'Type to search' : nothing ? 'No results' : null} />
      {youtube ? <>
        {videos.length > 0 && <TrackList items={videos} label="Videos" showAlbum={false} />}
        {data?.videos?.continuation && videos.length < MAX_LOADED && (
          <button type="button" className="load-more" onClick={() => void loadMore('videos')} disabled={more}>
            {more && <span className="inline-spinner" aria-hidden="true" />}
            {more ? 'Loading…' : 'Show more'}
          </button>
        )}
      </> : filter === 'all' ? <>
        {songs.length > 0 && <section aria-labelledby="songs-results">
          <div className="section-header"><h2 id="songs-results">Songs</h2>
            {(songs.length > 6 || Boolean(data?.songs?.continuation)) && (
              <button type="button" className="text-button" onClick={() => onFilter('songs')}>Show all</button>
            )}
          </div>
          <TrackList items={songs.slice(0, 6)} label="Songs" />
        </section>}
        {artists.length > 0 && <section aria-labelledby="artists-results">
          <div className="section-header"><h2 id="artists-results">Artists</h2>
            {(artists.length > 5 || Boolean(data?.artists?.continuation)) && (
              <button type="button" className="text-button" onClick={() => onFilter('artists')}>Show all</button>
            )}
          </div>
          <CardGrid label="Artists" round>
            {artists.slice(0, 5).map((item) => <MediaCard key={item.id} item={item} round subtitle={subtitleFor(item)} />)}
          </CardGrid>
        </section>}
        {albums.length > 0 && <section aria-labelledby="albums-results">
          <div className="section-header"><h2 id="albums-results">Albums</h2>
            {(albums.length > 5 || Boolean(data?.albums?.continuation)) && (
              <button type="button" className="text-button" onClick={() => onFilter('albums')}>Show all</button>
            )}
          </div>
          <CardGrid label="Albums">{albums.slice(0, 5).map((item) => <MediaCard key={item.id} item={item} subtitle={subtitleFor(item)} />)}</CardGrid>
        </section>}
        {playlists.length > 0 && <section aria-labelledby="playlists-results">
          <div className="section-header"><h2 id="playlists-results">Playlists</h2>
            {(playlists.length > 5 || Boolean(data?.playlists?.continuation)) && (
              <button type="button" className="text-button" onClick={() => onFilter('playlists')}>Show all</button>
            )}
          </div>
          <CardGrid label="Playlists">{playlists.slice(0, 5).map((item) => <MediaCard key={item.id} item={item} subtitle={subtitleFor(item)} />)}</CardGrid>
        </section>}
        {data?.failed && <p className="view-status">{data.failed}</p>}
      </> : <>
        {filter === 'songs' && songs.length > 0 && <TrackList items={songs} label="Songs" />}
        {filter !== 'songs' && (filter === 'artists' ? artists : filter === 'albums' ? albums : playlists).length > 0 && (
          <CardGrid label={filter} round={filter === 'artists'}>
            {(filter === 'artists' ? artists : filter === 'albums' ? albums : playlists).map((item) => (
              <MediaCard key={item.id} item={item} round={filter === 'artists'} subtitle={subtitleFor(item)} />
            ))}
          </CardGrid>
        )}
        {data?.[filter]?.continuation && (data[filter]!.items.length < MAX_LOADED) && (
          <button type="button" className="load-more" onClick={() => void loadMore(filter)} disabled={more}>
            {more && <span className="inline-spinner" aria-hidden="true" />}
            {more ? 'Loading…' : 'Show more'}
          </button>
        )}
      </>}
    </div>
  );
}
