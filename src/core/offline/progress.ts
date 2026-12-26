import { cacheName, type OfflineCollection } from './offline';

/** How far a set of songs is. `failed` songs are tried again later. */
export interface DownloadProgress { done: number; failed: number; total: number }

export function progressOf(collections: OfflineCollection[], ready: ReadonlySet<string>, failed: ReadonlySet<string>): DownloadProgress {
  const names = new Set(collections.flatMap((entry) => entry.tracks.map((track) => cacheName(track.id))).filter((name): name is string => name !== null));
  let done = 0;
  let missed = 0;
  for (const name of names) {
    if (ready.has(name)) done += 1;
    else if (failed.has(name)) missed += 1;
  }
  return { done, failed: missed, total: names.size };
}

/** Nothing left to try right now. */
export const settled = ({ done, failed, total }: DownloadProgress) => done + failed >= total;

/**
 * Notices collections that finish. A collection counts only once a song of it arrived in
 * this run, so opening the app again with everything saved says nothing.
 */
export class FinishWatch {
  private readonly before = new Map<string, number>();
  private readonly gained = new Set<string>();

  check(collections: OfflineCollection[], ready: ReadonlySet<string>, failed: ReadonlySet<string>): { title: string; progress: DownloadProgress }[] {
    const finished: { title: string; progress: DownloadProgress }[] = [];
    for (const collection of collections) {
      const { id, title } = collection.item;
      const progress = progressOf([collection], ready, failed);
      const last = this.before.get(id);
      if (last !== undefined && progress.done > last) this.gained.add(id);
      this.before.set(id, progress.done);
      if (this.gained.has(id) && settled(progress)) {
        this.gained.delete(id);
        finished.push({ title, progress });
      }
    }
    for (const id of this.before.keys()) if (!collections.some((entry) => entry.item.id === id)) { this.before.delete(id); this.gained.delete(id); }
    return finished;
  }
}
