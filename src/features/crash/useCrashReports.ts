import { useEffect, useState } from 'react';
import { clearCrashes, getCrashes, saveCrash, type CrashReport } from '../../core/crash/report';
import { invoke } from '../../core/platform/bridge';
import { isTauri } from '../../core/platform/runtime';

/** While on, keeps unexpected errors for review; crashes from earlier runs come first. */
export function useCrashReports(enabled: boolean): { crashes: CrashReport[]; dismiss: () => void } {
  const [crashes, setCrashes] = useState<CrashReport[]>([]);
  useEffect(() => {
    if (!enabled) { clearCrashes(); setCrashes([]); return; }
    let active = true;
    void (async () => {
      const native = isTauri() ? await invoke<string | null>('crash_take').catch(() => null) : null;
      if (native) saveCrash(native);
      if (active) setCrashes(getCrashes());
    })();
    const failed = (event: ErrorEvent) => { if (event.error) saveCrash(event.error); };
    const rejected = (event: PromiseRejectionEvent) => { if (event.reason instanceof Error) saveCrash(event.reason); };
    window.addEventListener('error', failed);
    window.addEventListener('unhandledrejection', rejected);
    return () => {
      active = false;
      window.removeEventListener('error', failed);
      window.removeEventListener('unhandledrejection', rejected);
    };
  }, [enabled]);
  return { crashes, dismiss: () => { clearCrashes(); setCrashes([]); } };
}
