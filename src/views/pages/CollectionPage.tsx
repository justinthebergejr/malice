import { useState } from 'react';
import { browseMusic } from '../../core/platform/music';
import { deletePlaylist, editPlaylist, removeFromPlaylist, savePlaylist } from '../../core/platform/accountActions';
import { trackItem, type MusicItem, type MusicPage } from '../../core/music/types';
import { useLoad } from '../../features/music/useLoad';
import { useDownload } from '../../features/offline/useOffline';
import { useOnline } from '../../features/offline/useOnline';
import type { MenuEntry } from '../ContextMenu';
import { CollectionProgress, DownloadButton } from '../Downloads';
import { Icon } from '../Icon';
import { ArtistNames, Artwork, LikedArt, MixArt, PrimaryActions, isMix, Status, TrackList, countLabel, totalDuration } from '../media';
import { useMusic } from '../MusicContext';
import { useCustomCovers } from '../../features/library/useCustomCovers';
import { clearCustomCover, setCustomCover } from '../../core/library/customCovers';
import { ConfirmDialog, PlaylistForm } from '../PlaylistDialogs';
import { firstPlayable } from './LibraryPage';

const MAX_LOADED = 1000;

/** An album or playlist, including Liked Songs. The account's own playlists can be edited. */
export function CollectionPage({ item, onDeleted, inLibrary = null }: {
  item: MusicItem;
  onDeleted?: () => void;
  /** Whether the playlist is saved in the account's library; null when unknown. */
  inLibrary?: boolean | null;
}) {
  const music = useMusic();
  const covers = useCustomCovers();
  const kind = item.kind === 'album' ? 'album' : 'playlist';
  // With no internet, a downloaded album or playlist opens from this device.
  const online = useOnline();
  const download = useDownload(item.id);
  const offlineCopy = online || !download ? null
    : download.collection.tracks.map(trackItem).filter((entry): entry is MusicItem => entry !== null);
  const { data: page, busy, error, retry, setData } = useLoad<MusicPage>(
    `${kind}:${item.id}:${music.connected}${offlineCopy ? ':saved' : ''}`,
    async () => (offlineCopy ? { items: offlineCopy, continuation: null } : browseMusic(item.id, kind)));
  const [more, setMore] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const [editing, setEditing] = useState<'details' | 'delete' | null>(null);
  const items = page?.items ?? [];
  const liked = item.id === 'LM';
  const header = page?.header ?? null;
  const owned = music.connected && kind === 'playlist' && !liked && header?.owned === true;
  const title = header?.title ?? item.title;
  // The album's artists, linked: from the page, else from its songs.
  const albumLinks = header?.artists?.length ? header.artists : items.find((entry) => entry.artists?.length)?.artists ?? item.artists;
  const albumArtist = header?.artists?.length ? header.artists.map((link) => link.name).join(', ') : item.artist || null;
  // Someone else's playlist (not a generated mix) can be saved to the library.
  const savable = music.connected && kind === 'playlist' && !liked && !owned && page !== null && inLibrary !== null
    && !/^(?:VL)?RD/u.test(item.id);
  const [saved, setSaved] = useState<boolean | null>(null);
  const isSaved = saved ?? inLibrary;
  const [saving, setSaving] = useState(false);
  const toggleSaved = () => {
    const next = !isSaved;
    setSaving(true);
    setSaved(next);
    savePlaylist(item.id, next).then(() => {
      music.notify(next ? 'Saved to library' : 'Removed from library');
      music.libraryChanged();
    }, () => { setSaved(!next); music.notify('Could not update library'); }).finally(() => setSaving(false));
  };

  const loadMore = async () => {
    if (!page?.continuation || more.busy || items.length >= MAX_LOADED) return;
    const cursor = page.continuation;
    setMore({ busy: true, error: null });
    try {
      const next = await browseMusic(item.id, kind, cursor);
      const continuation = !next.items.length || next.continuation === cursor ? null : next.continuation;
      const ids = page.setVideoIds && next.setVideoIds ? [...page.setVideoIds, ...next.setVideoIds] : null;
      setData({ ...page, items: [...page.items, ...next.items], continuation, setVideoIds: ids });
      setMore({ busy: false, error: null });
    } catch (failure) {
      setMore({ busy: false, error: failure instanceof Error ? failure.message : 'Music unavailable' });
    }
  };

  /** Owned playlists can drop a row; Liked Songs rows can be unliked from the shared menu. */
  const rowMenu = owned && page?.setVideoIds ? (song: MusicItem, index: number): MenuEntry[] => {
    const setId = page.setVideoIds?.[index];
    if (!setId || song.kind !== 'song') return [];
    return [{
      label: 'Remove from this playlist', icon: 'trash', danger: true,
      onSelect: () => {
        removeFromPlaylist(item.id, song.id, setId).then(() => {
          // Only the row that was removed; repeated songs keep their other rows.
          setData((latest) => {
            const at = latest.setVideoIds?.indexOf(setId) ?? -1;
            if (at < 0) return latest;
            return { ...latest, items: latest.items.filter((_, i) => i !== at),
              setVideoIds: latest.setVideoIds?.filter((_, i) => i !== at) ?? null };
          });
          music.notify('Removed from playlist');
          music.libraryChanged();
        }, () => music.notify('Could not remove the song'));
      },
    }];
  } : undefined;

  const customArt = covers[item.id.replace(/^VL/u, '')] ?? null;
  const originalArt = isMix(item)
    ? <MixArt id={item.id} title={title} large firstArt={items.length ? items[0].artUrl : undefined} />
    : <Artwork url={item.artUrl} large />;

  return (
    <div className="page">
      <header className="collection-header" onContextMenu={(event) => music.menu(event, item)}>
        {liked ? <LikedArt /> : customArt ? <Artwork url={customArt} large /> : originalArt}
        <div className="collection-meta">
          <span className="eyebrow">{liked ? 'Playlist' : kind === 'album' ? header?.category ?? 'Album' : 'Playlist'}
            {owned && header?.privacy && <span className="privacy-badge">{PRIVACY_LABEL[header.privacy]}</span>}</span>
          <h1>{title}</h1>
          {header?.description && <p className="collection-description">{header.description}</p>}
          {kind === 'album' ? (
            // Artist (linked) · year · songs · length.
            <p data-loading={page ? undefined : true}>
              <ArtistNames text={albumArtist} links={albumLinks} />
              {[header?.year ?? (trackCountDetail(item.detail) ? null : item.detail),
                page ? `${countLabel(items.length, Boolean(page.continuation))} songs` : '0 songs',
                page ? (items.length ? totalDuration(items) : null) : '0 min'].filter(Boolean).map((part) => ` · ${part}`).join('')}
            </p>
          ) : (
            <p data-loading={page ? undefined : true}>
              {[withoutTrackCount(item.artist), withoutTrackCount(item.detail),
                page ? `${countLabel(items.length, Boolean(page.continuation))} songs` : '0 songs',
                page ? (items.length ? totalDuration(items) : null) : '0 min'].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
      </header>
      <PrimaryActions disabled={!music.canPlay || !items.some((entry) => entry.available)}
        onPlay={() => music.playItems(items, firstPlayable(items), false, item)}
        onShuffle={() => music.playItems(items, firstPlayable(items), true, item)}>
        {savable && (
          <button type="button" className="button-tonal follow-button" aria-pressed={Boolean(isSaved)} disabled={saving}
            onClick={toggleSaved}><Icon name={isSaved ? 'check' : 'plus'} />{isSaved ? 'Saved' : 'Save'}</button>
        )}
        {owned && (
          <button type="button" className="button-tonal icon-only" aria-label="Edit details" title="Edit details"
            onClick={() => setEditing('details')}><Icon name="edit" /></button>
        )}
        {owned && (
          <button type="button" className="button-tonal icon-only" aria-label="Delete playlist" title="Delete playlist"
            onClick={() => setEditing('delete')}><Icon name="trash" /></button>
        )}
        <DownloadButton item={item} />
        <button type="button" className="button-tonal icon-only" aria-label={`More for ${title}`}
          onClick={(event) => music.menu(event, item)}><Icon name="more" /></button>
      </PrimaryActions>
      <CollectionProgress id={item.id} />
      {busy && !page && <TrackList items={[]} label={title} showAlbum={kind === 'playlist'} liked={liked} placeholder />}
      <Status busy={false} error={error} onRetry={retry} empty={page && items.length === 0 ? 'No songs' : null} />
      {items.length > 0 && <TrackList items={items} label={title} showAlbum={kind === 'playlist'} liked={liked} extraMenu={rowMenu} source={item} />}
      {kind === 'album' && page && (header?.released || header?.copyright) && (
        <footer className="album-footnotes">
          {header.released && <p>{header.released}</p>}
          {items.length > 0 && <p>{`${items.length} ${items.length === 1 ? 'song' : 'songs'}, ${totalDuration(items)}`}</p>}
          {header.copyright && <p>{header.copyright}</p>}
        </footer>
      )}
      {page?.continuation && items.length < MAX_LOADED && (
        <button type="button" className="load-more" onClick={() => void loadMore()} disabled={more.busy}>
          {more.busy && <span className="inline-spinner" aria-hidden="true" />}
          {more.busy ? 'Loading…' : more.error ?? 'Show more'}
        </button>
      )}

      {editing === 'details' && page && (
        <PlaylistForm mode="edit" onCancel={() => setEditing(null)}
          initial={{ title, description: header?.description ?? '', privacy: header?.privacy ?? 'PRIVATE' }}
          cover={{ art: customArt ? <Artwork url={customArt} large /> : originalArt, original: originalArt, custom: customArt !== null }}
          onSave={async (fields, cover) => {
            const edit = {
              title: fields.title !== title ? fields.title : undefined,
              description: fields.description !== (header?.description ?? '') ? fields.description : undefined,
              privacy: fields.privacy !== header?.privacy ? fields.privacy : undefined,
            };
            if (Object.values(edit).some((value) => value !== undefined)) await editPlaylist(item.id, edit);
            if (cover === null) clearCustomCover(item.id);
            else if (cover && !setCustomCover(item.id, cover)) music.notify('Not enough room to save that cover');
            setData((latest) => ({ ...latest, header: { owned: true, title: fields.title,
              description: fields.description || null, privacy: fields.privacy } }));
            setEditing(null);
            music.notify('Playlist updated');
            music.libraryChanged();
          }} />
      )}
      {editing === 'delete' && (
        <ConfirmDialog title="Delete playlist?" confirm="Delete" onCancel={() => setEditing(null)}
          detail={`"${title}" will be deleted from your YouTube Music account.`}
          onConfirm={async () => {
            await deletePlaylist(item.id);
            setEditing(null);
            music.notify('Playlist deleted');
            music.libraryChanged();
            onDeleted?.();
          }} />
      )}
    </div>
  );
}

const PRIVACY_LABEL = { PUBLIC: 'Public', UNLISTED: 'Unlisted', PRIVATE: 'Private' } as const;

/** Drop "65 tracks" pieces from a card's "atJustin • 65 tracks": the song count is shown anyway. */
function withoutTrackCount(text: string | null | undefined): string | null {
  const kept = (text ?? '').split(/\s+[•·]\s+/u).filter((part) => part.trim() && !trackCountDetail(part));
  return kept.length ? kept.join(' · ') : null;
}

/** "15 tracks" from the card duplicates the song count shown next to it. */
function trackCountDetail(detail: string | null | undefined): boolean {
  return Boolean(detail && /^\d[\d,.]*\s+(tracks?|songs?)$/iu.test(detail.trim()));
}
