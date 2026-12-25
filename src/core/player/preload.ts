import type { Track } from '../library/types';

/** Songs fetched ahead, and the most to spend on that per day (0: no limit). */
export const PRELOAD_COUNTS = [0, 1, 2, 3, 5] as const;
export const PRELOAD_LIMITS_MB = [100, 250, 500, 1024, 0] as const;

const KEY = 'malice.preload.usage';
/** YouTube audio is about 130 kbit/s; original files on a server are often lossless. */
const BYTES_PER_SEC = { youtube: 16_500, jellyfin: 120_000, local: 0 } as const;
const UNKNOWN_LENGTH_SEC = 240;

const today = (now: Date) => `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;

/** Estimated from length and source; the exact size is only known once a song is asked for. */
export function estimateBytes(track: Track): number {
  return (track.durationSec > 0 ? track.durationSec : UNKNOWN_LENGTH_SEC) * BYTES_PER_SEC[track.source];
}

export function usedToday(now = new Date()): number {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { day?: unknown; bytes?: unknown } | null;
    return saved?.day === today(now) && typeof saved.bytes === 'number' && saved.bytes > 0 ? saved.bytes : 0;
  } catch { return 0; }
}

/** Counts the song against today's limit; false (and nothing counted) when it won't fit. */
export function spend(track: Track, limitMb: number, now = new Date()): boolean {
  const bytes = usedToday(now) + estimateBytes(track);
  if (limitMb > 0 && bytes > limitMb * 1024 * 1024) return false;
  try { localStorage.setItem(KEY, JSON.stringify({ day: today(now), bytes })); } catch { /* counts nothing */ }
  return true;
}

/** The next songs in play order, wrapping when the whole queue repeats. */
export function upcoming(queue: Track[], index: number, repeat: 'off' | 'one' | 'all', count: number): Track[] {
  if (repeat === 'one' || index < 0) return [];
  const after = queue.slice(index + 1, index + 1 + count);
  if (repeat === 'all' && after.length < count) after.push(...queue.slice(0, Math.min(index, count - after.length)));
  return after.filter((track, at) => track.source !== 'local' && after.findIndex((other) => other.id === track.id) === at);
}
