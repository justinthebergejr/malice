import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { cacheName, getOffline, subscribeOffline, type OfflineCollection } from '../../core/offline/offline';
import { FinishWatch, progressOf, type DownloadProgress } from '../../core/offline/progress';
import type { MusicItem } from '../../core/music/types';
import { offlineReady } from '../../core/platform/cache';
import { downloadTrack } from '../../core/platform/media';
import { isTauri } from '../../core/platform/runtime';
import { isOnline, useOnline } from './useOnline';

const NONE: OfflineCollection[] = [];
const POLL_MS = 2000;
const GIVE_UP_MS = 5 * 60_000;
const RETRY_MS = 10 * 60_000;

interface Downloads {
  /** Cache names of the songs known to be fully downloaded. */
  ready: ReadonlySet<string>;
  /** Songs that didn't download; they are tried again later. */
  failed: ReadonlySet<string>;
  /** The song downloading now. */
  current: string | null;
}
const EMPTY: Downloads = { ready: new Set(), failed: new Set(), current: null };
let downloads = EMPTY;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const equal = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((id) => b.has(id));

function update(change: Partial<Downloads>): void {
  const next = { ...downloads, ...change };
  if (equal(next.ready, downloads.ready)) next.ready = downloads.ready;
  if (equal(next.failed, downloads.failed)) next.failed = downloads.failed;
  if (next.ready === downloads.ready && next.failed === downloads.failed && next.current === downloads.current) return;
  downloads = next;
  for (const listener of listeners) listener();
}

export const useOffline = () => useSyncExternalStore(subscribeOffline, getOffline, () => NONE);
export const useDownloads = () => useSyncExternalStore(subscribe, () => downloads, () => EMPTY);

const same = (a: string, b: string) => a.replace(/^VL/u, '') === b.replace(/^VL/u, '');

/** The saved copy of an album or playlist and how much of it is here; null when it isn't saved. */
export function useDownload(id: string): { collection: OfflineCollection; progress: DownloadProgress } | null {
  const collection = useOffline().find((entry) => same(entry.item.id, id));
  const { ready, failed } = useDownloads();
  return useMemo(() => (collection ? { collection, progress: progressOf([collection], ready, failed) } : null), [collection, failed, ready]);
}

/** While offline, which of these songs can't play; null online or before that is known. */
export function useMissingOffline(items: MusicItem[]): ReadonlySet<string> | null {
  const online = useOnline();
  const names = useMemo(() => (online || !isTauri() ? '' : items.filter((item) => item.kind === 'song').map((item) => item.id).join(' ')), [items, online]);
  const { ready } = useDownloads();
  const [missing, setMissing] = useState<{ names: string; ids: ReadonlySet<string> } | null>(null);
  useEffect(() => {
    if (!names) return;
    let active = true;
    const ids = names.split(' ');
    offlineReady(ids).then((found) => { if (active) setMissing({ names, ids: new Set(ids.filter((id) => !found.has(id))) }); }, () => undefined);
    return () => { active = false; };
  }, [names, ready]);
  return names && missing?.names === names ? missing.ids : null;
}

/** Offline, marks songs that aren't on this device as unavailable. */
export async function playableNow(items: MusicItem[]): Promise<MusicItem[]> {
  if (isOnline() || !isTauri()) return items;
  const found = await offlineReady(items.filter((item) => item.kind === 'song').map((item) => item.id)).catch(() => null);
  return found ? items.map((item) => (item.kind === 'song' && !found.has(item.id) ? { ...item, available: false } : item)) : items;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const failedAt = new Map<string, number>();
const watch = new FinishWatch();

/** Downloads what is missing, one song at a time, while the app is open and online. */
export function useOfflineDownloads(enabled: boolean, onFinished: (title: string, progress: DownloadProgress) => void): void {
  const collections = useOffline();
  const online = useOnline();
  const finished = useRef(onFinished);
  finished.current = onFinished;
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void (async () => {
      const wanted = new Map(collections.flatMap((entry) => entry.tracks.map((track) => [cacheName(track.id), track] as const))
        .filter((entry): entry is [string, (typeof entry)[1]] => entry[0] !== null));
      while (active) {
        const done = await offlineReady([...wanted.keys()]).catch(() => null);
        if (!active || !done) return;
        for (const id of failedAt.keys()) if (done.has(id) || !wanted.has(id)) failedAt.delete(id);
        const failed = new Set(failedAt.keys());
        const next = online ? [...wanted].find(([id]) => !done.has(id) && Date.now() - (failedAt.get(id) ?? 0) > RETRY_MS) : undefined;
        update({ ready: done, failed, current: next?.[0] ?? null });
        for (const { title, progress } of watch.check(collections, done, failed)) finished.current(title, progress);
        if (!next) {
          // Coming back online, or a change to the list, starts this again.
          if (done.size === wanted.size || !online) return;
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
        } catch { if (active && isOnline()) failedAt.set(id, Date.now()); else await wait(POLL_MS); }
      }
    })();
    return () => { active = false; update({ current: null }); };
  }, [collections, enabled, online]);
}
