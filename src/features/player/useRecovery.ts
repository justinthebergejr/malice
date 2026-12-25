import { useEffect, useRef, useState } from 'react';
import type { PlayerController } from '../../core/player/PlayerController';
import type { PlayerSnapshot } from '../../core/player/types';

const DELAYS_MS = [1000, 3000, 8000, 15_000, 30_000];

/**
 * After a dropout, play the song again from where it stopped. Offline: wait for the
 * connection. Online: a few tries with growing gaps. Returns true while it is trying, so
 * the queue does not skip a song that will come back.
 */
export function useRecovery(player: PlayerController, snapshot: PlayerSnapshot): boolean {
  const attempts = useRef({ id: '', count: 0 });
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const change = () => setOnline(navigator.onLine !== false);
    window.addEventListener('online', change);
    window.addEventListener('offline', change);
    return () => { window.removeEventListener('online', change); window.removeEventListener('offline', change); };
  }, []);

  const track = snapshot.track;
  const failed = snapshot.state === 'error' && track !== null && track.source !== 'local';
  const id = track?.id ?? '';
  if (attempts.current.id !== id) attempts.current = { id, count: 0 };
  // Failed for lack of a connection, not because it is unavailable: try it once back online.
  if (failed && !online && attempts.current.count === 0) attempts.current.count = 1;
  // Playing well past the last failure: the next dropout gets a full set of tries.
  const playing = snapshot.state === 'playing';
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => { attempts.current.count = 0; }, 20_000);
    return () => window.clearTimeout(timer);
  }, [playing, id]);

  // A song that never started while online is unavailable, not interrupted: let it skip.
  const code = snapshot.error?.code;
  const interrupted = code === 'network' || (code !== 'resolve' && code !== 'aborted' && snapshot.positionSec > 1);
  const recovering = failed && (!online || ((interrupted || attempts.current.count > 0) && attempts.current.count < DELAYS_MS.length));
  useEffect(() => {
    if (!recovering || !online) return;
    const delay = DELAYS_MS[Math.min(attempts.current.count, DELAYS_MS.length - 1)];
    const timer = window.setTimeout(() => { attempts.current.count += 1; void player.play(); }, delay);
    return () => window.clearTimeout(timer);
  }, [recovering, online, player]);
  return recovering;
}
