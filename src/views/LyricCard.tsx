import { useEffect, useRef, useState } from 'react';
import type { Track } from '../core/library/types';
import { drawCard } from '../core/lyrics/card';
import type { Lyrics } from '../core/lyrics/types';
import { readArtwork } from '../core/platform/artwork';
import { copyImage, saveImage } from '../core/platform/saveImage';
import { Dialog } from './Dialog';
import { artistOnly } from './media';

const MAX_LINES = 5;

/** Pick up to five lines in a row; the card is drawn as an image to copy or save. */
export function LyricCard({ song, lyrics, startAt, onClose, onDone }: {
  song: Track; lyrics: Lyrics; startAt: number; onClose: () => void; onDone: (notice: string) => void;
}) {
  const lines = lyrics.lines.map((line) => line.text.trim()).filter(Boolean);
  const first = Math.max(0, Math.min(lines.length - 1, startAt));
  const [range, setRange] = useState<[number, number]>([first, first]);
  const [cover, setCover] = useState<ImageBitmap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const { artUrl, title } = song;
  const artist = artistOnly(song.artist) ?? '';

  useEffect(() => {
    if (!artUrl) return;
    const request = new AbortController();
    readArtwork(artUrl, request.signal).then((bytes) => createImageBitmap(new Blob([bytes])))
      .then((image) => { if (!request.signal.aborted) setCover(image); }, () => undefined);
    return () => request.abort();
  }, [artUrl]);
  const picked = lines.slice(range[0], range[1] + 1).join('\n');
  useEffect(() => {
    if (canvas.current) drawCard(canvas.current, { lines: picked.split('\n'), title, artist, cover });
  }, [artist, cover, picked, title]);
  useEffect(() => { list.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'center' }); }, []);

  /** A line next to the selection extends it; any other starts a new one. */
  const pick = (at: number) => setRange(([from, to]) => {
    if (at >= from && at <= to) return [at, at];
    if (at === from - 1 && to - at < MAX_LINES) return [at, to];
    if (at === to + 1 && at - from < MAX_LINES) return [from, at];
    return [at, at];
  });
  const finish = async (action: (image: Promise<Blob>) => Promise<boolean>, notice: string) => {
    const element = canvas.current;
    if (!element) return;
    setError(null);
    const image = new Promise<Blob>((resolve, reject) => { element.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('empty'))), 'image/png'); });
    try { if (await action(image)) onDone(notice); } catch { setError('That didn’t work'); }
  };
  return (
    <Dialog title="Lyric card" onClose={onClose} wide actions={<>
      <button type="button" className="button-tonal" onClick={() => void finish(copyImage, 'Card copied')}>Copy</button>
      <button type="button" className="button-accent" onClick={() => void finish((image) => saveImage(image, `${title} lyrics`), 'Card saved')}>Save</button>
    </>}>
      <div className="lyric-card">
        <canvas ref={canvas} role="img" aria-label={`Card: ${picked.replace(/\n/gu, ', ')}`} />
        <ul ref={list} aria-label={`Lines, up to ${MAX_LINES}`}>
          {lines.map((line, at) => (
            <li key={at}><button type="button" aria-pressed={at >= range[0] && at <= range[1]} onClick={() => pick(at)}>{line}</button></li>
          ))}
        </ul>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
    </Dialog>
  );
}
