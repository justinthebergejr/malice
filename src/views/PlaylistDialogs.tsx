import { useState, type ReactNode } from 'react';
import { coverFromFile, pickImage } from '../core/library/customCovers';
import type { MusicItem } from '../core/music/types';
import { MAX_PLAYLIST_DESCRIPTION, MAX_PLAYLIST_TITLE, type Privacy } from '../core/platform/accountActions';
import { Dialog } from './Dialog';
import { Icon } from './Icon';
import { Artwork, LikedArt } from './media';

export interface PlaylistFields { title: string; description: string; privacy: Privacy }

const PRIVACY: { value: Privacy; label: string }[] = [
  { value: 'PRIVATE', label: 'Private' },
  { value: 'UNLISTED', label: 'Unlisted' },
  { value: 'PUBLIC', label: 'Public' },
];

/** New playlist, or the details of one the account owns. */
export function PlaylistForm({ mode, initial, onCancel, onSave, cover }: {
  mode: 'create' | 'edit';
  initial?: Partial<PlaylistFields>;
  onCancel: () => void;
  /** `cover` is a new Malice-only cover, null to drop the custom one, undefined when unchanged. */
  onSave: (fields: PlaylistFields, cover?: string | null) => Promise<void>;
  /** The current cover, and whether it's one picked in Malice. Shows the cover editor. */
  cover?: { art: ReactNode; original: ReactNode; custom: boolean };
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [privacy, setPrivacy] = useState<Privacy>(initial?.privacy ?? 'PRIVATE');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newCover, setNewCover] = useState<string | null | undefined>(undefined);
  const ready = title.trim().length > 0 && !busy;
  const custom = newCover === undefined ? cover?.custom ?? false : newCover !== null;

  const chooseCover = async () => {
    const file = await pickImage();
    if (!file) return;
    try {
      setNewCover(await coverFromFile(file));
      setError(null);
    } catch (failure) {
      setError(failure instanceof Error && failure.message.length < 80 ? failure.message : 'Could not read that image');
    }
  };

  const save = () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    onSave({ title: title.trim(), description: description.trim(), privacy }, newCover).catch((failure: unknown) => {
      setBusy(false);
      setError(failure instanceof Error ? failure.message : 'Playlist not updated');
    });
  };

  return (
    <Dialog title={mode === 'create' ? 'New playlist' : 'Edit details'} onClose={onCancel} onSubmit={save} busy={busy}
      wide={cover !== undefined}
      actions={<>
        <button type="button" className="button-tonal" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="submit" className="button-accent" disabled={!ready}>
          {busy && <span className="inline-spinner" aria-hidden="true" />}{mode === 'create' ? 'Create' : 'Save'}
        </button>
      </>}>
      <div className={cover ? 'edit-layout' : 'edit-fields'}>
      {cover && (
        <div className="edit-cover">
          <button type="button" className="edit-cover-art" onClick={() => void chooseCover()} disabled={busy}
            aria-label={custom ? 'Change cover' : 'Choose cover'}>
            {newCover ? <span className="art art-large"><img src={newCover} alt="" /></span>
              : newCover === null ? cover.original : cover.art}
            <span className="edit-cover-badge" aria-hidden="true"><Icon name="edit" /></span>
          </button>
          {custom && (
            <button type="button" className="field-link" onClick={() => setNewCover(null)} disabled={busy}>
              Use YouTube Music cover
            </button>
          )}
        </div>
      )}
      <div className="edit-fields">
      <label className="field">
        <span>Name</span>
        <input value={title} maxLength={MAX_PLAYLIST_TITLE} onChange={(event) => setTitle(event.target.value)} required />
      </label>
      <label className="field">
        <span>Description</span>
        <textarea value={description} maxLength={MAX_PLAYLIST_DESCRIPTION} rows={3}
          onChange={(event) => setDescription(event.target.value)} />
      </label>
      <fieldset className="field">
        <legend>Visibility</legend>
        <div className="segmented" role="radiogroup" aria-label="Visibility">
          {PRIVACY.map((option) => (
            <button key={option.value} type="button" role="radio" aria-checked={privacy === option.value}
              aria-selected={privacy === option.value} onClick={() => setPrivacy(option.value)}>{option.label}</button>
          ))}
        </div>
      </fieldset>
      </div>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
    </Dialog>
  );
}

/** Pick one of the account's playlists for a song, or start a new one with it. */
export function AddToPlaylist({ songTitle, playlists, loading, onPick, onNew, onClose }: {
  songTitle: string;
  playlists: MusicItem[];
  loading: boolean;
  onPick: (playlist: MusicItem) => Promise<void>;
  onNew: () => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const shown = playlists.filter((p) => p.id !== 'LM' && p.title.toLowerCase().includes(filter.trim().toLowerCase()));

  const pick = (playlist: MusicItem) => {
    setBusy(playlist.id);
    setError(null);
    onPick(playlist).catch((failure: unknown) => {
      setBusy(null);
      setError(failure instanceof Error && failure.message === 'Playlist not updated'
        ? 'That playlist cannot be changed from this account' : 'Could not add to playlist');
    });
  };

  return (
    <Dialog title="Add to playlist" onClose={onClose} busy={busy !== null}
      actions={<button type="button" className="button-tonal" onClick={onClose} disabled={busy !== null}>Cancel</button>}>
      <p className="dialog-subject">{songTitle}</p>
      {playlists.length > 6 && (
        <input className="dialog-filter" type="search" placeholder="Find a playlist" aria-label="Find a playlist"
          value={filter} onChange={(event) => setFilter(event.target.value)} />
      )}
      <ul className="playlist-picker" aria-label="Playlists">
        <li>
          <button type="button" onClick={onNew} disabled={busy !== null}>
            <span className="picker-new"><Icon name="plus" /></span><span className="row-title">New playlist</span>
          </button>
        </li>
        {shown.map((playlist) => (
          <li key={playlist.id}>
            <button type="button" onClick={() => pick(playlist)} disabled={busy !== null}>
              {playlist.id === 'LM' ? <LikedArt /> : <Artwork url={playlist.artUrl} icon="list" />}
              <span className="title-stack">
                <span className="row-title">{playlist.title}</span>
                {playlist.artist && <span className="row-subtitle">{playlist.artist}</span>}
              </span>
              {busy === playlist.id && <span className="inline-spinner" aria-label="Adding" />}
            </button>
          </li>
        ))}
      </ul>
      {loading && <p className="view-status">Loading playlists…</p>}
      {error && <p className="field-error" role="alert">{error}</p>}
    </Dialog>
  );
}

export function ConfirmDialog({ title, detail, confirm, onConfirm, onCancel }: {
  title: string; detail: string; confirm: string; onConfirm: () => Promise<void>; onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = () => {
    setBusy(true);
    setError(null);
    onConfirm().catch((failure: unknown) => {
      setBusy(false);
      setError(failure instanceof Error ? failure.message : 'Something went wrong');
    });
  };
  return (
    <Dialog title={title} onClose={onCancel} onSubmit={run} busy={busy}
      actions={<>
        <button type="button" className="button-tonal" onClick={onCancel} disabled={busy} data-autofocus>Cancel</button>
        <button type="submit" className="button-danger" disabled={busy}>
          {busy && <span className="inline-spinner" aria-hidden="true" />}{confirm}
        </button>
      </>}>
      <p className="dialog-detail">{detail}</p>
      {error && <p className="field-error" role="alert">{error}</p>}
    </Dialog>
  );
}
