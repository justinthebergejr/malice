import { useEffect, useRef, useState } from 'react';
import type { PlayerController } from '../../core/player/PlayerController';
import type { PlayerSnapshot } from '../../core/player/types';
import { invoke } from '../../core/platform/bridge';
import { isTauri } from '../../core/platform/runtime';

export interface PerformanceFigures {
  /** Milliseconds from the page starting to load to the first screen. */
  startupMs: number | null;
  /** Milliseconds from choosing the last song to hearing it. */
  loadMs: number | null;
  memoryMb: number | null;
  bufferSec: number;
}

let startupMs: number | null = null;
/** Call once the first screen is up. */
export function markStarted(): void { startupMs ??= Math.round(performance.now()); }

/** Measured only while the overlay is on. */
export function usePerformance(player: PlayerController, snapshot: PlayerSnapshot, enabled: boolean): PerformanceFigures {
  const [figures, setFigures] = useState<PerformanceFigures>({ startupMs, loadMs: null, memoryMb: null, bufferSec: 0 });
  const loadingSince = useRef<number | null>(null);
  const { state } = snapshot;
  useEffect(() => {
    if (state === 'loading') { loadingSince.current = performance.now(); return; }
    if (state === 'playing' && loadingSince.current !== null) {
      const loadMs = Math.round(performance.now() - loadingSince.current);
      setFigures((current) => ({ ...current, loadMs }));
    }
    loadingSince.current = null;
  }, [state]);
  useEffect(() => {
    if (!enabled) return;
    const measure = async () => {
      const bytes = isTauri() ? await invoke<number>('memory_used').catch(() => null) : null;
      setFigures((current) => ({ ...current, startupMs, bufferSec: player.bufferedAhead(), memoryMb: bytes === null ? null : Math.round(bytes / 1048576) }));
    };
    void measure();
    const timer = window.setInterval(() => void measure(), 1000);
    return () => window.clearInterval(timer);
  }, [enabled, player]);
  return figures;
}
