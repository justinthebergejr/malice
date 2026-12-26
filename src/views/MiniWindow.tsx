import { useEffect, useState, type CSSProperties } from 'react';
import '../App.css';
import { onMiniState, sendMiniAction, sendMiniReady, type MiniState } from '../core/platform/mini';
import { closeWindow } from '../core/platform/window';
import { CORAL_PALETTE } from '../core/theme/tokens';
import { paletteStyle } from './AppShell';
import { Icon } from './Icon';
import { artistOnly } from './media';
import { TrackArtwork } from './TrackArtwork';

/** The always-on-top mini player. It only shows what the main window sends. */
export function MiniWindow() {
  const [state, setState] = useState<MiniState | null>(null);
  useEffect(() => {
    const stop = onMiniState(setState);
    void stop.then(() => sendMiniReady());
    return () => { void stop.then((off) => off()); };
  }, []);
  useEffect(() => { document.documentElement.dataset.theme = state?.light ? 'light' : 'dark'; }, [state?.light]);
  const progress = state && state.durationSec > 0 ? Math.min(1, state.positionSec / state.durationSec) : 0;
  const gradient = state?.gradient ?? null;
  return (
    <main className="mini-window" data-tauri-drag-region data-ambient={gradient ? true : undefined} style={{
      ...paletteStyle(state?.palette ?? CORAL_PALETTE), '--progress': `${progress * 100}%`,
      ...(gradient && { '--ambient-1': gradient[0], '--ambient-2': gradient[1], '--ambient-3': gradient[2], '--ambient-4': gradient[3] }),
    } as CSSProperties}>
      <TrackArtwork url={state?.artUrl ?? null} title={state?.title ?? null} />
      <div className="mini-window-text" data-tauri-drag-region>
        <span className="row-title" data-tauri-drag-region>{state?.title ?? 'No track'}</span>
        <span className="row-subtitle" data-tauri-drag-region>{artistOnly(state?.artist ?? null) ?? ''}</span>
        <span className="mini-window-rail" data-tauri-drag-region aria-hidden="true"><i /></span>
      </div>
      <div className="mini-window-controls">
        <button type="button" className="transport-button" aria-label="Previous track" disabled={!state?.title} onClick={() => void sendMiniAction('previous')}><Icon name="previous" /></button>
        <button type="button" className="play-button" aria-label={state?.playing ? 'Pause playback' : 'Play'} disabled={!state?.title}
          onClick={() => void sendMiniAction('play-pause')}><Icon name={state?.playing ? 'pause' : 'play'} /></button>
        <button type="button" className="transport-button" aria-label="Next track" disabled={!state?.title} onClick={() => void sendMiniAction('next')}><Icon name="next" /></button>
      </div>
      <button type="button" className="ghost-icon mini-window-close" aria-label="Close mini player" onClick={() => void closeWindow()}><Icon name="close" /></button>
    </main>
  );
}
