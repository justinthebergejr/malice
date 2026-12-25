import type { Track } from '../library/types';
import { normalizeTrack } from '../library/normalize';
import type { PlayerSnapshot, RestoredQueue } from './types';

/**
 * The queue and position from the last run, kept on this device so the app opens where
 * the listener left off. The position is stored apart from the queue: it changes every
 * few seconds, the queue rarely.
 */
const QUEUE_KEY = 'malice.session.queue';
const POSITION_KEY = 'malice.session.position';
/** Songs kept around the current one; a long radio queue is trimmed to this. */
const MAX_BEFORE = 50;
const MAX_AFTER = 300;

/** `current` replaces the playing entry (a music video plays under another track ID). */
export function saveQueue(snapshot: PlayerSnapshot, current: Track | null): void {
  try {
    if (!snapshot.track || snapshot.index < 0) return;
    const queue = snapshot.queue.map((track, at) => (at === snapshot.index && current ? current : track));
    const from = Math.max(0, snapshot.index - MAX_BEFORE);
    localStorage.setItem(QUEUE_KEY, JSON.stringify({
      queue: queue.slice(from, snapshot.index + 1 + MAX_AFTER),
      index: snapshot.index - from,
      queued: snapshot.queued ?? 0,
      shuffle: snapshot.shuffle,
      repeat: snapshot.repeat,
    }));
  } catch { /* resume is a convenience */ }
}

export function savePosition(trackId: string, positionSec: number): void {
  try { localStorage.setItem(POSITION_KEY, JSON.stringify({ trackId, positionSec: Math.floor(positionSec) })); } catch { /* same */ }
}

export function clearSession(): void {
  try { localStorage.removeItem(QUEUE_KEY); localStorage.removeItem(POSITION_KEY); } catch { /* same */ }
}

export function readSession(): RestoredQueue | null {
  try {
    const saved = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? 'null') as Record<string, unknown> | null;
    if (!saved || !Array.isArray(saved.queue) || !Number.isInteger(saved.index)) return null;
    const index = saved.index as number;
    const tracks = saved.queue.slice(0, MAX_BEFORE + MAX_AFTER + 1).map(normalizeTrack);
    const current = tracks[index];
    if (!current) return null;
    // Damaged entries are dropped; the current song keeps its place among what is left.
    const queue = tracks.filter((track): track is Track => track !== null);
    const position = JSON.parse(localStorage.getItem(POSITION_KEY) ?? 'null') as Record<string, unknown> | null;
    const positionSec = position?.trackId === current.id && typeof position.positionSec === 'number'
      && Number.isFinite(position.positionSec) ? Math.max(0, position.positionSec) : 0;
    const queued = Number.isInteger(saved.queued) ? Math.max(0, saved.queued as number) : 0;
    return {
      queue, index: queue.indexOf(current), positionSec,
      queued: queue.length === tracks.length ? Math.min(queued, queue.length - index - 1) : 0,
      shuffle: saved.shuffle === true,
      repeat: saved.repeat === 'one' || saved.repeat === 'all' ? saved.repeat : 'off',
    };
  } catch {
    return null;
  }
}
