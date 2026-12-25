import { useEffect, useRef, useState } from 'react';
import { bestMatch, MAX_IMPORT, parsePlaylistFile, type ImportedSong } from '../core/import/playlistFile';
import { createPlaylist, addToPlaylist } from '../core/platform/accountActions';
import { searchMusic } from '../core/platform/music';
import { Dialog } from './Dialog';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const BATCH = 100;

/** Reads a playlist file, finds each song on YouTube Music, then makes a private playlist. */
export function ImportDialog({ onClose, onDone }: { onClose: () => void; onDone: (id: string, title: string, count: number) => void }) {
  const [name, setName] = useState('');
  const [songs, setSongs] = useState<ImportedSong[]>([]);
  const [checked, setChecked] = useState(0);
  const [found, setFound] = useState<string[]>([]);
  const [missing, setMissing] = useState<ImportedSong[]>([]);
  const [phase, setPhase] = useState<'pick' | 'matching' | 'review' | 'saving'>('pick');
  const [error, setError] = useState<string | null>(null);
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (file.size > MAX_FILE_BYTES) { setError('That file is too large'); return; }
    const list = parsePlaylistFile(await file.text());
    if (!list.length) { setError('No songs found in that file'); return; }
    setSongs(list);
    setName((current) => current || file.name.replace(/\.[^.]+$/u, '').replace(/_/gu, ' '));
  };

  const match = async () => {
    setPhase('matching');
    setChecked(0);
    const ids: string[] = [];
    const lost: ImportedSong[] = [];
    let failures = 0;
    for (const song of songs) {
      if (!active.current) return;
      try {
        const page = await searchMusic(`${song.title} ${song.artist}`.slice(0, 60), 'songs');
        const hit = bestMatch(song, page.items);
        if (hit) ids.push(hit.id); else lost.push(song);
        failures = 0;
      } catch {
        lost.push(song);
        failures += 1;
        // Several in a row is the connection or a rate limit, not these songs.
        if (failures >= 5) { if (active.current) { setError('YouTube Music stopped answering. Try again later.'); setPhase('pick'); } return; }
      }
      if (active.current) setChecked((count) => count + 1);
    }
    if (!active.current) return;
    setFound([...new Set(ids)]);
    setMissing(lost);
    setPhase('review');
  };

  const save = async () => {
    setPhase('saving');
    setError(null);
    try {
      const id = await createPlaylist(name, '', 'PRIVATE', found.slice(0, BATCH));
      for (let at = BATCH; at < found.length; at += BATCH) await addToPlaylist(id, found.slice(at, at + BATCH));
      onDone(id, name.trim(), found.length);
    } catch (failure) {
      if (!active.current) return;
      setError(failure instanceof Error ? failure.message : 'Playlist not created');
      setPhase('review');
    }
  };

  const ready = name.trim().length > 0;
  return (
    <Dialog title="Import playlist" onClose={onClose} busy={phase === 'saving'}
      onSubmit={() => { if (!ready) return; if (phase === 'pick' && songs.length) void match(); else if (phase === 'review' && found.length) void save(); }}
      actions={<>
        <button type="button" className="button-tonal" onClick={onClose} disabled={phase === 'saving'}>Cancel</button>
        {phase === 'pick' && <button type="submit" className="button-accent" disabled={!songs.length || !ready}>Find songs</button>}
        {phase !== 'pick' && <button type="submit" className="button-accent" disabled={phase !== 'review' || !found.length}>Create playlist</button>}
      </>}>
      {phase === 'pick' && <>
        <p className="dialog-detail">Spotify CSV (from Exportify) or an Apple Music text export, up to {MAX_IMPORT} songs.</p>
        <label className="field"><span>File</span>
          <input type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" onChange={(event) => void pick(event.target.files?.[0])} /></label>
        {songs.length > 0 && <label className="field"><span>Name · {songs.length} songs</span>
          <input value={name} maxLength={150} onChange={(event) => setName(event.target.value)} /></label>}
      </>}
      {phase === 'matching' && <>
        <p className="dialog-detail" role="status">Finding song {Math.min(checked + 1, songs.length)} of {songs.length}</p>
        <progress className="import-progress" max={songs.length} value={checked} aria-label="Songs checked" />
      </>}
      {(phase === 'review' || phase === 'saving') && <>
        <p className="dialog-detail">{found.length} of {songs.length} songs found.</p>
        {missing.length > 0 && <details className="settings-licenses"><summary>{missing.length} not found</summary>
          <ul className="import-missing">{missing.map((song, at) => <li key={at}>{song.artist} – {song.title}</li>)}</ul></details>}
      </>}
      {error && <p className="field-error" role="alert">{error}</p>}
    </Dialog>
  );
}
