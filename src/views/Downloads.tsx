import type { MusicItem } from '../core/music/types';
import { removeOffline } from '../core/offline/offline';
import { progressOf, settled, type DownloadProgress } from '../core/offline/progress';
import { useDownload, useDownloads, useOffline } from '../features/offline/useOffline';
import { useOnline } from '../features/offline/useOnline';
import { Icon } from './Icon';
import { useMusic } from './MusicContext';

const percent = ({ done, total }: DownloadProgress) => (total ? Math.round((done / total) * 100) : 0);

function Bar({ progress, label }: { progress: DownloadProgress; label: string }) {
  return (
    <span className="download-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
      <i style={{ width: `${percent(progress)}%` }} />
    </span>
  );
}

/** The mark beside anything saved on this device. */
export function DownloadedMark() {
  return <span className="downloaded-mark" role="img" aria-label="Downloaded" title="Downloaded"><Icon name="downloaded" /></span>;
}

/** The mark for an album or playlist whose songs are all here. */
export function CollectionMark({ id }: { id: string }) {
  const saved = useDownload(id);
  return saved && saved.progress.done === saved.progress.total ? <DownloadedMark /> : null;
}

/** Download, cancel or remove an album or playlist. */
export function DownloadButton({ item }: { item: MusicItem }) {
  const music = useMusic();
  const saved = useDownload(item.id);
  if (!music.download) return null;
  const complete = saved !== null && saved.progress.done === saved.progress.total;
  const label = !saved ? 'Download' : complete ? 'Remove download' : 'Cancel download';
  return (
    <button type="button" className="button-tonal icon-only" aria-label={label} title={label} onClick={() => {
      if (!saved) { music.download?.(item); return; }
      removeOffline(saved.collection.item.id);
      music.notify(complete ? 'Download removed' : 'Download canceled');
    }}><Icon name={!saved ? 'download' : complete ? 'downloaded' : 'close'} /></button>
  );
}

/** "12 of 40 downloaded" with a bar, until everything is here. */
export function CollectionProgress({ id }: { id: string }) {
  const saved = useDownload(id);
  const online = useOnline();
  if (!saved || saved.progress.done === saved.progress.total) return null;
  const { progress } = saved;
  return (
    <div className="download-progress">
      <span>{`${progress.done} of ${progress.total} downloaded`}{!online ? ' · Offline' : progress.failed ? ` · ${progress.failed} failed` : ''}</span>
      <Bar progress={progress} label="Download progress" />
    </div>
  );
}

/** Title bar: the connection when it is gone, and everything still downloading. */
export function ConnectionStatus({ onOpen }: { onOpen: () => void }) {
  const online = useOnline();
  const collections = useOffline();
  const { ready, failed } = useDownloads();
  const progress = progressOf(collections, ready, failed);
  return (
    <>
      <span role="status">{!online && <span className="status-chip"><Icon name="offline" /><span className="status-chip-text">Offline</span></span>}</span>
      {online && !settled(progress) && (
        <button type="button" className="status-chip" onClick={onOpen} title="Downloads" aria-label={`Downloads, ${progress.done} of ${progress.total}`}>
          <Icon name="download" />
          <span className="status-chip-text">{progress.done} of {progress.total}</span>
          <Bar progress={progress} label="Downloading" />
        </button>
      )}
    </>
  );
}
