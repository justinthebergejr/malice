import { useEffect, useRef } from 'react';
import type { Track } from '../../core/library/types';
import type { PlayerController } from '../../core/player/PlayerController';
import { clearSession, readSession, savePosition, saveQueue } from '../../core/player/session';
import type { PlayerSnapshot } from '../../core/player/types';

const POSITION_EVERY_SEC = 5;

/** Restores the last queue once at launch, then keeps the saved copy up to date. */
export function useSession(player: PlayerController, snapshot: PlayerSnapshot, song: Track | null, enabled: boolean): void {
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const saved = enabled ? readSession() : null;
    if (saved) player.restore(saved);
  }, [enabled, player]);

  // Snapshots copy the queue each tick, so compare what is in it, not its identity.
  const key = `${snapshot.index}|${snapshot.queued ?? 0}|${snapshot.shuffle}|${snapshot.repeat}|${song?.id ?? ''}|${snapshot.queue.map((track) => track.id).join(',')}`;
  const latest = useRef({ snapshot, song });
  latest.current = { snapshot, song };
  useEffect(() => {
    if (!enabled) { clearSession(); return; }
    const timer = window.setTimeout(() => saveQueue(latest.current.snapshot, latest.current.song), 400);
    return () => window.clearTimeout(timer);
  }, [enabled, key]);

  const step = Math.floor(snapshot.positionSec / POSITION_EVERY_SEC);
  useEffect(() => {
    const { song: current, snapshot: now } = latest.current;
    if (enabled && current) savePosition(current.id, now.positionSec);
  }, [enabled, step, song?.id, snapshot.state]);

  useEffect(() => {
    if (!enabled) return;
    const flush = () => {
      const { snapshot: now, song: current } = latest.current;
      if (!current) return;
      saveQueue(now, current);
      savePosition(current.id, player.currentTime());
    };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [enabled, player]);
}
