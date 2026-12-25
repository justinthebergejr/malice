import { useMemo, useState, useSyncExternalStore } from 'react';
import { trackItem, type MusicItem } from '../../core/music/types';
import { deleteSmart, getSmart, runSmart, saveSmart, subscribeSmart, type SmartPlaylist } from '../../core/library/smart';
import { cacheName, removeOffline } from '../../core/offline/offline';
import { useHistory } from '../../features/history/useHistory';
import { useOffline, useOfflineReady } from '../../features/offline/useOffline';
import { useMusic } from '../MusicContext';
import { SmartDialog } from '../SmartDialog';
import { Icon } from '../Icon';
import { Artwork, CardGrid, MediaCard, PrimaryActions, Status, TrackList, totalDuration } from '../media';
import { firstPlayable } from './LibraryPage';

export type LocalKind = 'smart' | 'offline';
const NONE: SmartPlaylist[] = [];
export const useSmart = () => useSyncExternalStore(subscribeSmart, getSmart, () => NONE);

const card = (id: string, title: string, artUrl: string | null): MusicItem => (
  { id, kind: 'playlist', title, artist: '', album: null, durationSec: 0, artUrl, available: true });
const songs = (count: number) => `${count} ${count === 1 ? 'song' : 'songs'}`;

/** Library's Smart tab. */
export function SmartGrid({ liked, onOpen }: { liked: MusicItem[]; onOpen: (id: string, title: string) => void }) {
  const music = useMusic();
  const history = useHistory();
  const lists = useSmart();
  const [creating, setCreating] = useState(false);
  const filled = useMemo(() => lists.map((rules) => ({ rules, items: runSmart(rules, history, liked) })), [history, liked, lists]);
  return (
    <>
      <div className="songs-summary"><button type="button" className="button-tonal" onClick={() => setCreating(true)}><Icon name="plus" />New smart playlist</button></div>
      <Status busy={false} error={null} empty={lists.length ? null : 'No smart playlists'} />
      <CardGrid label="Smart playlists">
        {filled.map(({ rules, items }) => (
          <MediaCard key={rules.id} item={card(rules.id, rules.name, items[0]?.artUrl ?? null)} subtitle={songs(items.length)}
            art={<Artwork url={items[0]?.artUrl ?? null} icon="sparkles" large />} onOpen={() => onOpen(rules.id, rules.name)} menu={false}
            onPlay={() => { if (items.length) music.playItems(items, firstPlayable(items)); }} />
        ))}
      </CardGrid>
      {creating && <SmartDialog initial={null} onClose={() => setCreating(false)}
        onSave={(rules) => { saveSmart(rules); setCreating(false); onOpen(rules.id, rules.name); }} />}
    </>
  );
}

/** Library's Downloads tab. */
export function OfflineGrid({ onOpen }: { onOpen: (id: string, title: string) => void }) {
  const music = useMusic();
  const collections = useOffline();
  const ready = useOfflineReady();
  return (
    <>
      <Status busy={false} error={null} empty={collections.length ? null : 'No downloads. Right-click an album or playlist to add one.'} />
      <CardGrid label="Downloads">
        {collections.map(({ item, tracks }) => {
          const done = tracks.filter((track) => ready.has(cacheName(track.id) ?? '')).length;
          return <MediaCard key={item.id} item={{ ...item, artUrl: item.artUrl ?? tracks[0]?.artUrl ?? null }} onOpen={() => onOpen(item.id, item.title)}
            onPlay={() => { const items = tracks.map(trackItem).filter((entry): entry is MusicItem => entry !== null); music.playItems(items, firstPlayable(items)); }}
            subtitle={done === tracks.length ? songs(done) : `${done} of ${tracks.length} downloaded`} />;
        })}
      </CardGrid>
    </>
  );
}

/** One smart playlist, or one downloaded album or playlist (which works with no internet). */
export function LocalCollectionPage({ kind, id, liked, onGone }: { kind: LocalKind; id: string; liked: MusicItem[]; onGone: () => void }) {
  const music = useMusic();
  const history = useHistory();
  const smart = useSmart().find((entry) => entry.id === id);
  const saved = useOffline().find((entry) => entry.item.id === id);
  const ready = useOfflineReady();
  const [editing, setEditing] = useState(false);
  // A shuffled list keeps its order while the page is open, rather than reshuffling per play.
  const [openedWith] = useState(history);
  const items = useMemo(() => (kind === 'smart'
    ? smart ? runSmart(smart, smart.sort === 'shuffle' ? openedWith : history, liked) : []
    : (saved?.tracks ?? []).map(trackItem).filter((item): item is MusicItem => item !== null)), [history, kind, liked, openedWith, saved, smart]);
  const title = kind === 'smart' ? smart?.name : saved?.item.title;
  if (!title) return <div className="page"><p className="view-status">No longer here</p></div>;
  const done = saved ? saved.tracks.filter((track) => ready.has(cacheName(track.id) ?? '')).length : 0;
  return (
    <div className="page">
      <header className="page-header">
        <h1>{title}</h1>
        <div className="toolbar-end">
          {kind === 'smart' && <button type="button" className="button-tonal" onClick={() => setEditing(true)}><Icon name="edit" />Edit</button>}
          <button type="button" className="button-tonal" onClick={() => {
            if (kind === 'smart') deleteSmart(id); else removeOffline(id);
            onGone();
          }}><Icon name="trash" />{kind === 'smart' ? 'Delete' : 'Remove download'}</button>
        </div>
      </header>
      {items.length > 0 && <div className="songs-summary">
        <PrimaryActions disabled={!music.canPlay} onPlay={() => music.playItems(items, firstPlayable(items))}
          onShuffle={() => music.playItems(items, firstPlayable(items), true)} />
        <span className="summary-meta">{saved && kind === 'offline' && done < saved.tracks.length ? `${done} of ${saved.tracks.length} downloaded · ` : ''}
          {songs(items.length)} · {totalDuration(items)}</span>
      </div>}
      <Status busy={false} error={null} empty={items.length ? null : 'No songs match yet'} />
      {items.length > 0 && <TrackList items={items} label={title} />}
      {editing && smart && <SmartDialog initial={smart} onClose={() => setEditing(false)}
        onSave={(rules) => { saveSmart(rules); setEditing(false); }} />}
    </div>
  );
}
