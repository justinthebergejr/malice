import { getAudioEngine } from '../audio/AudioEngine';
import { invoke } from './bridge';
import { isTauri } from './runtime';
import { isMac } from './window';

export interface OutputDevice { id: string; name: string }
export interface Outputs { devices: OutputDevice[]; current: string | null }

/** Chromium's per-app output choice, on the audio graph itself (Windows). */
type SinkContext = AudioContext & { setSinkId?: (id: string) => Promise<void> };
let chosen = '';

/** macOS switches the system output; elsewhere Malice's own output moves, if it can. */
export const outputsAreSystemWide = () => isTauri() && isMac;
export const canChooseOutput = (): boolean => outputsAreSystemWide()
  || (typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype && Boolean(navigator.mediaDevices?.enumerateDevices));

export async function listOutputs(): Promise<Outputs> {
  if (outputsAreSystemWide()) return invoke<Outputs>('output_devices');
  const found = await navigator.mediaDevices.enumerateDevices();
  const devices = found.filter((device) => device.kind === 'audiooutput' && device.deviceId && device.label && device.deviceId !== 'communications')
    .map((device) => ({ id: device.deviceId === 'default' ? '' : device.deviceId, name: device.label }));
  return { devices, current: devices.some((device) => device.id === chosen) ? chosen : devices[0]?.id ?? null };
}

export async function selectOutput(id: string): Promise<void> {
  if (outputsAreSystemWide()) { await invoke('output_select', { id }); return; }
  await (getAudioEngine().ctx as SinkContext).setSinkId?.(id);
  chosen = id;
}

/**
 * Chromium hides device names until the page may use a microphone. Ask once, from a click,
 * and stop the microphone at once: nothing is recorded.
 */
export async function revealOutputs(): Promise<void> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  for (const track of stream.getTracks()) track.stop();
}
