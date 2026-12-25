import { useEffect, useSyncExternalStore } from 'react';
import { cacheName, getOffline, subscribeOffline, type OfflineCollection } from '../../core/offline/offline';
import { offlineReady } from '../../core/platform/cache';
import { downloadTrack } from '../../core/platform/media';

const NONE: OfflineCollection[] = [];
const POLL_MS = 2000;
const GIVE_UP_MS = 5 * 60_000;
const RETRY_MS = 10 * 60_000;

/** Cache names of the songs known to be fully downloaded. */
let ready: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
const subscribeReady = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const EMPTY: ReadonlySet<string> = new Set();

export const useOffline = () => useSyncExternalStore(subscribeOffline, getOffline, () => NONE);
export const useOfflineReady = () => useSyncExternalStore(subscribeReady, () => ready, () => EMPTY);

function setReady(next: Set<string>): void {
  if (next.size === ready.size && [...next].every((id) => ready.has(id))) return;
  ready = next;
  for (const listener of listeners) listener();
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Downloads what is missing, one song at a time, while the app is open and online. */
export function useOfflineDownloads(enabled: boolean): void {
  const collections = useOffline();
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const failedAt = new Map<string, number>();
    void (async () => {
      const wanted = new Map(collections.flatMap((entry) => entry.tracks.map((track) => [cacheName(track.id), track] as const))
        .filter((entry): entry is [string, (typeof entry)[1]] => entry[0] !== null));
      const refresh = async () => { const found = await offlineReady([...wanted.keys()]); if (active) setReady(found); return found; };
      while (active) {
        const done = await refresh().catch(() => null);
        if (!active || !done) return;
        const next = [...wanted].find(([id]) => !done.has(id) && Date.now() - (failedAt.get(id) ?? 0) > RETRY_MS);
        if (!next || navigator.onLine === false) {
          if (done.size === wanted.size) return;
          await wait(30_000);
          continue;
        }
        const [id, track] = next;
        const started = Date.now();
        try {
          await downloadTrack(track);
          while (active && !(await offlineReady([id])).has(id)) {
            if (Date.now() - started > GIVE_UP_MS) throw new Error('timed out');
            await wait(POLL_MS);
          }
        } catch { failedAt.set(id, Date.now()); }
      }
    })();
    return () => { active = false; };
  }, [collections, enabled]);
}
