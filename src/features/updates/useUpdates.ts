import { useEffect, useRef, useSyncExternalStore } from 'react';
import { invoke, listen } from '../../core/platform/bridge';

export interface UpdateState { step: 'idle' | 'checking' | 'latest' | 'available' | 'installing'; version: string | null; percent: number; error: string | null }
const IDLE: UpdateState = { step: 'idle', version: null, percent: 0, error: null };
const EVERY_MS = 12 * 60 * 60_000;

let state = IDLE;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
function set(patch: Partial<UpdateState>) { state = { ...state, ...patch }; for (const listener of listeners) listener(); }
export const useUpdateState = () => useSyncExternalStore(subscribe, () => state, () => IDLE);
const message = (error: unknown) => (typeof error === 'string' ? error : 'Updates unavailable');

/** The new version's number when there is one. */
export async function checkForUpdate(): Promise<string | null> {
  if (state.step === 'checking' || state.step === 'installing') return null;
  set({ step: 'checking', error: null });
  try {
    const found = await invoke<{ version: string } | null>('update_check');
    set(found ? { step: 'available', version: found.version } : { step: 'latest', version: null });
    return found?.version ?? null;
  } catch (error) { set({ step: 'idle', error: message(error) }); return null; }
}

/** The app restarts when this works. */
export async function installUpdate(): Promise<void> {
  if (state.step !== 'available') return;
  set({ step: 'installing', percent: 0, error: null });
  const stop = listen<number>('update://progress', ({ payload }) => set({ percent: payload }));
  try { await invoke('update_install'); }
  catch (error) { set({ step: 'available', error: message(error) }); }
  finally { void stop.then((off) => off(), () => undefined); }
}

/** Checks at start and twice a day, and says so once per version. */
export function useUpdates(enabled: boolean, notify: (text: string) => void): void {
  const latest = useRef(notify);
  latest.current = notify;
  const told = useRef<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const run = () => void checkForUpdate().then((version) => {
      if (!version || told.current === version) return;
      told.current = version;
      latest.current(`Malice ${version} is available in Settings`);
    });
    // After the first screen and song have loaded.
    const first = setTimeout(run, 10_000);
    const timer = setInterval(run, EVERY_MS);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [enabled]);
}
