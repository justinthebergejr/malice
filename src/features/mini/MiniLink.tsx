import { useEffect, useRef, useState } from 'react';
import type { Track } from '../../core/library/types';
import { onMiniAction, onMiniClosed, onMiniReady, sendMiniState, type MiniAction, type MiniState } from '../../core/platform/mini';
import { NEUTRAL_GRADIENT } from '../../core/theme/palette';
import type { ArtworkPalette } from '../../core/theme/tokens';

/** Keeps the mini player window showing the song and passes its buttons back. Draws nothing. */
export function MiniLink({ song, playing, positionSec, durationSec, palette, artwork, light, onAction }: {
  song: Track | null; playing: boolean; positionSec: number; durationSec: number;
  palette: ArtworkPalette;
  /** Cover Art Inspired is on. */
  artwork: boolean; light: boolean; onAction: (action: MiniAction) => void;
}) {
  // Counts window loads, so a reloaded window gets the state again; 0 is closed.
  const [loads, setLoads] = useState(0);
  const act = useRef(onAction);
  act.current = onAction;
  useEffect(() => {
    const stops = [
      onMiniReady(() => setLoads((count) => count + 1)),
      onMiniClosed(() => setLoads(0)),
      onMiniAction((action) => act.current(action)),
    ];
    return () => { for (const stop of stops) void stop.then((off) => off(), () => undefined); };
  }, []);
  const state: MiniState = {
    title: song?.title ?? null, artist: song?.artist ?? null, artUrl: song?.artUrl ?? null, playing,
    // Whole seconds are enough for the progress line.
    positionSec: Math.floor(positionSec), durationSec, light, gradient: artwork ? palette.gradient ?? NEUTRAL_GRADIENT : null, palette: { ...palette, glow: undefined },
  };
  const key = JSON.stringify(state);
  useEffect(() => { if (loads) void sendMiniState(JSON.parse(key) as MiniState).catch(() => undefined); }, [key, loads]);
  return null;
}
