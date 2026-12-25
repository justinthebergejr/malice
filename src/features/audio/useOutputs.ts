import { useCallback, useEffect, useRef, useState } from 'react';
import { rememberSound, soundFor, soundOf } from '../../core/audio/deviceSound';
import { canChooseOutput, listOutputs, selectOutput, type Outputs } from '../../core/platform/outputs';
import type { Settings } from '../../core/settings/settings';

const NONE: Outputs = { devices: [], current: null };
const POLL_MS = 5000;

/** The output devices, kept current while `enabled`. */
export function useOutputs(enabled: boolean): { outputs: Outputs; select: (id: string) => Promise<void>; refresh: () => Promise<void> } {
  const [outputs, setOutputs] = useState<Outputs>(NONE);
  const refresh = useCallback(async () => {
    if (!canChooseOutput()) return;
    const next = await listOutputs().catch(() => NONE);
    setOutputs((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
  }, []);
  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [enabled, refresh]);
  const select = useCallback(async (id: string) => { await selectOutput(id); await refresh(); }, [refresh]);
  return { outputs, select, refresh };
}

/** Switches the equalizer to what was last used with the device now playing. */
export function useDeviceSound(settings: Settings, change: (patch: Partial<Settings>) => void): void {
  const on = settings.soundPerDevice;
  const { outputs } = useOutputs(on);
  const name = outputs.devices.find((device) => device.id === outputs.current)?.name ?? null;
  const active = useRef<string | null>(null);
  const sound = JSON.stringify(soundOf(settings));
  useEffect(() => {
    if (!on) { active.current = null; return; }
    if (!name) return;
    if (active.current !== name) {
      active.current = name;
      const saved = soundFor(name);
      if (saved) { change(saved); return; }
    }
    rememberSound(name, JSON.parse(sound));
  }, [change, name, on, sound]);
}
