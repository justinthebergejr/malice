import { useEffect, useSyncExternalStore } from 'react';
import { invoke } from '../../core/platform/bridge';
import { forgetSync, mergeDocuments } from './sync';

export interface SyncState { folder: string | null; busy: boolean; at: number | null; error: string | null }
const EVERY_MS = 5 * 60_000;
const OFF: SyncState = { folder: null, busy: false, at: null, error: null };

let state = OFF;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
function set(patch: Partial<SyncState>) { state = { ...state, ...patch }; for (const listener of listeners) listener(); }
export const useSyncState = () => useSyncExternalStore(subscribe, () => state, () => OFF);

const message = (error: unknown) => (typeof error === 'string' ? error : 'Sync failed');
let written: string | null = null;

export async function syncNow(): Promise<void> {
  if (!state.folder || state.busy) return;
  set({ busy: true });
  try {
    const { others, unreadable } = await invoke<{ others: string[]; unreadable: number }>('sync_exchange', { data: null });
    if (!state.folder) return;
    const document = mergeDocuments(others);
    if (document !== written) {
      await invoke('sync_exchange', { data: document });
      written = document;
    }
    set({ at: Date.now(), error: unreadable ? `${unreadable} ${unreadable === 1 ? 'device uses' : 'devices use'} another passphrase` : null });
  } catch (error) { set({ error: message(error) }); }
  finally { set({ busy: false }); }
}

export async function setUpSync(passphrase: string): Promise<boolean> {
  set({ busy: true, error: null });
  try {
    const status = await invoke<{ folder: string } | null>('sync_setup', { passphrase });
    set({ busy: false });
    if (!status) return false;
    written = null;
    forgetSync();
    set({ folder: status.folder });
    await syncNow();
    return true;
  } catch (error) { set({ busy: false, error: message(error) }); return false; }
}

export async function stopSync(): Promise<void> {
  try { await invoke('sync_off'); forgetSync(); written = null; set(OFF); }
  catch (error) { set({ error: message(error) }); }
}

/** Syncs at start, every few minutes, and when the window is left or returned to. */
export function useSync(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    invoke<{ folder: string } | null>('sync_status').then((status) => {
      if (active && status) { set({ folder: status.folder }); void syncNow(); }
    }, () => undefined);
    const run = () => void syncNow();
    const timer = setInterval(run, EVERY_MS);
    document.addEventListener('visibilitychange', run);
    return () => { active = false; clearInterval(timer); document.removeEventListener('visibilitychange', run); };
  }, [enabled]);
}
