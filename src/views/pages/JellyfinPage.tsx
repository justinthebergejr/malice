import { useEffect, useState } from 'react';
import type { MusicItem } from '../../core/music/types';
import { jellyfinBrowse } from '../../core/platform/jellyfin';
import type { JellyfinTab } from '../../features/navigation/useNavigation';
import { CardGrid, FilterField, MediaCard, PrimaryActions, Segmented, Status, TrackList, subtitleFor } from '../media';
import { useMusic } from '../MusicContext';
import { firstPlayable } from './LibraryPage';

interface Section { items: MusicItem[]; continuation: string | null; busy: boolean; error: string | null; loaded: boolean }
const EMPTY: Section = { items: [], continuation: null, busy: false, error: null, loaded: false };

/** The signed-in Jellyfin server's music library: one kind at a time, searchable on the server. */
export function JellyfinPage({ tab, onTab, serverName, onExpired }: {
  tab: JellyfinTab; onTab: (tab: JellyfinTab) => void; serverName: string; onExpired: () => void;
}) {
  const music = useMusic();
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [section, setSection] = useState<Section>(EMPTY);
  const [attempt, setAttempt] = useState(0);

  // Search on the server, a moment after typing stops.
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let active = true;
    setSection({ ...EMPTY, busy: true });
    jellyfinBrowse(tab, search || null).then(
      (page) => { if (active) setSection({ items: page.items, continuation: page.continuation, busy: false, error: null, loaded: true }); },
      (error: unknown) => {
        if (!active) return;
        const message = error instanceof Error ? error.message : 'Jellyfin unavailable';
        if (message === 'Sign-in expired' || message === 'Not connected') onExpired();
        setSection({ ...EMPTY, error: message, loaded: true });
      },
    );
    return () => { active = false; };
  }, [tab, search, attempt, onExpired]);

  const more = () => {
    if (!section.continuation || section.busy) return;
    const from = section.continuation;
    setSection((s) => ({ ...s, busy: true }));
    jellyfinBrowse(tab, search || null, from).then(
      (page) => setSection((s) => s.continuation !== from ? s
        : { ...s, items: [...s.items, ...page.items], continuation: page.continuation, busy: false }),
      () => setSection((s) => ({ ...s, busy: false })),
    );
  };

  const songs = tab === 'songs';
  const items = section.items;
  return (
    <div className="page">
      <header className="page-header"><h1>{serverName}</h1></header>
      <div className="library-toolbar">
        <Segmented label="Jellyfin" value={tab} onChange={(value) => onTab(value)} options={[
          { value: 'albums', label: 'Albums' },
          { value: 'artists', label: 'Artists' },
          { value: 'playlists', label: 'Playlists' },
          { value: 'songs', label: 'Songs' },
        ]} />
        <div className="toolbar-end">
          <FilterField value={query} onChange={setQuery} placeholder={`Search ${tab}`} />
        </div>
      </div>

      {songs && items.length > 0 && (
        <div className="songs-summary">
          <PrimaryActions disabled={!music.canPlay}
            onPlay={() => music.playItems(items, firstPlayable(items))}
            onShuffle={() => music.playItems(items, firstPlayable(items), true)} />
        </div>
      )}

      <Status busy={section.busy && !section.loaded}
        skeleton={songs ? 'tracks' : tab === 'artists' ? 'round-cards' : 'cards'}
        error={section.error} onRetry={() => setAttempt((n) => n + 1)}
        empty={section.loaded && !section.error && items.length === 0 ? (search ? 'No matches' : 'Nothing here yet') : null} />

      {section.loaded && items.length > 0 && (songs
        ? <TrackList items={items} label="Songs" />
        : (
          <CardGrid label={tab} round={tab === 'artists'}>
            {items.map((item) => (
              <MediaCard key={item.id} item={item} round={tab === 'artists'} subtitle={subtitleFor(item)} />
            ))}
          </CardGrid>
        ))}

      {section.continuation && (
        <button type="button" className="load-more" onClick={more} disabled={section.busy}>
          {section.busy && <span className="inline-spinner" aria-hidden="true" />}
          {section.busy ? 'Loading…' : 'Show more'}
        </button>
      )}
    </div>
  );
}
