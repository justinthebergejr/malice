import type { Settings } from '../settings/settings';

/** Equalizer settings remembered for each output device, by its name. */
export type DeviceSound = Pick<Settings, 'eqGains' | 'eqPreset' | 'eqOn' | 'parametric' | 'headphone' | 'crossfeed'>;
const KEY = 'malice.sound.devices';
const MAX_DEVICES = 30;

export const soundOf = ({ eqGains, eqPreset, eqOn, parametric, headphone, crossfeed }: Settings): DeviceSound => (
  { eqGains, eqPreset, eqOn, parametric, headphone, crossfeed });

function read(): Record<string, DeviceSound> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved as Record<string, DeviceSound> : {};
  } catch { return {}; }
}

/** The values are checked again when they go through `updateSettings`. */
export function soundFor(device: string): DeviceSound | null {
  const saved = read();
  return Object.prototype.hasOwnProperty.call(saved, device) && saved[device] && typeof saved[device] === 'object' ? saved[device] : null;
}

export function rememberSound(device: string, sound: DeviceSound): void {
  const { [device]: _old, ...others } = read();
  const kept = Object.entries(others).slice(-(MAX_DEVICES - 1));
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...kept, [device, sound]]))); } catch { /* preference only */ }
}
