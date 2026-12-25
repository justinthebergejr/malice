import { useMemo, useState } from 'react';
import type { MusicItem } from '../../core/music/types';
import { LIKED_SONGS, type LibrarySection, type SectionState } from '../../features/library/useAccountLibrary';
import type { LibraryTab } from '../../features/navigation/useNavigation';
import { pinKey, usePins, withPinsFirst } from '../../features/library/pins';
import {
  CardGrid, FilterField, LayoutToggle, LikedArt, MediaCard, PrimaryActions, Segmented, SelectMenu, Status,
  TrackList, countLabel, subtitleFor, totalDuration, type Layout,
} from '../media';
import { useMusic } from '../MusicContext';
import { isTauri } from '../../core/platform/runtime';
import { OfflineGrid, SmartGrid, type LocalKind } from './LocalPages';
import { Icon } from '../Icon';

type Sort = 'recent' | 'name';

export function LibraryPage({ tab, onTab, sections, onMore, onRetry, connected, onOpenLocal, onImport }: {
  onOpenLocal: (kind: LocalKind, id: string, title: string) => void; onImport: () => void;
  tab: LibraryTab; onTab: (tab: LibraryTab) => void;
  sections: Record<LibrarySection, SectionState>; onMore: (section: LibrarySection) => void;
  onRetry: (section: LibrarySection) => void; connected: boolean;
}) {
  const music = useMusic();
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState<Sort>('recent');
  const [layout, setLayout] = useState<Layout>('grid');
  const local: LocalKind | null = tab === 'smart' || tab === 'offline' ? tab : null;
  const section = sections[tab === 'smart' || tab === 'offline' ? 'songs' : tab];
  const pins = usePins();

  const items = useMemo(() => {
    const needle = filter.trim().toLocaleLowerCase();
    const matching = needle ? section.items.filter((item) =>
      `${item.title} ${item.artist} ${item.album ?? ''}`.toLocaleLowerCase().includes(needle)) : section.items;
    const sorted = sort === 'name' ? [...matching].sort((a, b) => a.title.localeCompare(b.title)) : matching;
    // Pinned playlists stay on top, whatever the sort.
    return tab === 'playlists' ? withPinsFirst(sorted, pins) : sorted;
  }, [filter, pins, section.items, sort, tab]);

  const count = (key: LibrarySection) => sections[key].loaded
    ? countLabel(sections[key].items.length + (key === 'playlists' ? 1 : 0), Boolean(sections[key].continuation)) : null;

  const tabs = (
    <Segmented label="Library" value={tab} onChange={(value) => { setFilter(''); onTab(value); }} options={[
      { value: 'playlists', label: 'Playlists', count: connected ? count('playlists') : null },
      { value: 'songs', label: 'Songs', count: connected ? count('songs') : null },
      { value: 'artists', label: 'Artists', count: connected ? count('artists') : null },
      { value: 'albums', label: 'Albums', count: connected ? count('albums') : null },
      { value: 'smart', label: 'Smart' },
      ...(isTauri() ? [{ value: 'offline' as const, label: 'Downloads' }] : []),
    ]} />
  );
  if (local) {
    return (
      <div className="page">
        <header className="page-header"><h1>Your Library</h1></header>
        <div className="library-toolbar">{tabs}</div>
        {local === 'smart' ? <SmartGrid liked={connected ? sections.songs.items : []} onOpen={(id, title) => onOpenLocal('smart', id, title)} />
          : <OfflineGrid onOpen={(id, title) => onOpenLocal('offline', id, title)} />}
      </div>
    );
  }

  if (!connected) {
    return (
      <div className="page">
        <header className="page-header"><h1>Your Library</h1></header>
        <div className="library-toolbar">{tabs}</div>
        <p className="view-status">Sign in from your profile picture or Settings to see your library.</p>
      </div>
    );
  }

  const songs = tab === 'songs';
  return (
    <div className="page">
      <header className="page-header">
        <h1>Your Library</h1>
        <div className="toolbar-end">
          <button type="button" className="button-tonal" onClick={onImport}><Icon name="download" />Import</button>
          <button type="button" className="button-tonal" onClick={() => music.newPlaylist()}><Icon name="plus" />New playlist</button>
        </div>
      </header>
      <div className="library-toolbar">
        {tabs}
        <div className="toolbar-end">
          <FilterField value={filter} onChange={setFilter} placeholder="Filter library" />
          <SelectMenu label="Sort" value={sort} onChange={setSort}
            options={[{ value: 'recent', label: 'Recently added' }, { value: 'name', label: 'Name' }]} />
          {!songs && <LayoutToggle value={layout} onChange={setLayout} />}
        </div>
      </div>

      {songs && section.items.length > 0 && (
        <div className="songs-summary">
          <PrimaryActions disabled={!music.canPlay || items.length === 0}
            onPlay={() => music.playItems(items, firstPlayable(items), false, LIKED_SONGS)}
            onShuffle={() => music.playItems(items, firstPlayable(items), true, LIKED_SONGS)} />
          <span className="summary-meta">
            {countLabel(section.items.length, Boolean(section.continuation))} songs · {totalDuration(section.items)}
          </span>
        </div>
      )}

      <Status busy={section.busy && !section.loaded}
        skeleton={songs || layout === 'list' ? 'tracks' : tab === 'artists' ? 'round-cards' : 'cards'}
        error={section.error} onRetry={() => onRetry(tab as LibrarySection)}
        empty={section.loaded && !section.error && items.length === 0 && !(tab === 'playlists' && !filter)
          ? (filter ? 'No matches' : 'Nothing here yet') : null} />

      {(section.loaded || !section.busy) && (
        songs ? (items.length > 0 && <TrackList items={items} label="Liked songs" liked source={LIKED_SONGS} />)
          : layout === 'grid' ? (
            <CardGrid label={tab} round={tab === 'artists'}>
              {tab === 'playlists' && !filter && <LikedCard count={count('songs')} />}
              {items.map((item) => (
                <MediaCard key={item.id} item={item} round={tab === 'artists'}
                  subtitle={tab === 'playlists' && pins.includes(pinKey(item.id))
                    ? ['Pinned', subtitleFor(item)].filter(Boolean).join(' · ') : subtitleFor(item)} />
              ))}
            </CardGrid>
          ) : (
            <TrackList items={tab === 'playlists' && !filter ? [LIKED_SONGS, ...items] : items}
              label={tab} showAlbum={false} numbered={false} />
          )
      )}

      {section.continuation && !filter && (
        <button type="button" className="load-more" onClick={() => onMore(tab as LibrarySection)} disabled={section.busy}>
          {section.busy && <span className="inline-spinner" aria-hidden="true" />}
          {section.busy ? 'Loading…' : 'Show more'}
        </button>
      )}
    </div>
  );
}

function LikedCard({ count }: { count: string | null }) {
  return (
    <MediaCard item={LIKED_SONGS} art={<LikedArt />}
      subtitle={<><span className="pinned">Pinned</span>{count ? ` · ${count} songs` : ''}</>} />
  );
}

export function firstPlayable(items: MusicItem[]): number {
  return Math.max(0, items.findIndex((item) => item.kind === 'song' && item.available));
}

