import { useEffect, useRef, useSyncExternalStore } from 'react';
import { onShortcut, setShortcuts, type ShortcutAction, type ShortcutKeys } from '../../core/platform/shortcuts';

const NONE: ShortcutAction[] = [];
let conflicts = NONE;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** Actions whose keys another app already holds. */
export function useShortcutConflicts(): ShortcutAction[] {
  return useSyncExternalStore(subscribe, () => conflicts, () => NONE);
}

export function useGlobalShortcuts(enabled: boolean, keys: ShortcutKeys, run: (action: ShortcutAction) => void): void {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    if (!enabled) return;
    const unlisten = onShortcut((action) => latest.current(action));
    return () => { void unlisten.then((stop) => stop(), () => undefined); };
  }, [enabled]);

  const id = JSON.stringify(keys);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setShortcuts(JSON.parse(id) as ShortcutKeys).then((refused) => {
      if (!active) return;
      conflicts = refused;
      for (const listener of listeners) listener();
    }, () => undefined);
    return () => { active = false; };
  }, [enabled, id]);
}
