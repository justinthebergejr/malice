import { useEffect, useRef, useSyncExternalStore } from 'react';
import {
  onPluginMessage, onRemoteAction, sendRemoteState, setControl, startPlugins, type ControlStatus, type RemoteAction, type RemotePlayer,
} from '../../core/platform/remote';

export type ControlState = { status: ControlStatus | null; error: string | null };
const OFF: ControlState = { status: null, error: null };
let control = OFF;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
function setState(next: ControlState) { control = next; for (const listener of listeners) listener(); }
export const useControl = () => useSyncExternalStore(subscribe, () => control, () => OFF);

export async function applyControl(on: boolean, renew = false): Promise<void> {
  try { setState({ status: await setControl(on, renew), error: null }); }
  catch (error) { setState({ status: null, error: typeof error === 'string' ? error : 'Control API unavailable' }); }
}

/** Tells the control API and plugins what is playing, and does what they ask. */
export function useRemote(enabled: boolean, controlOn: boolean, player: RemotePlayer, act: (action: RemoteAction) => void, notify: (text: string) => void): void {
  const latest = useRef({ act, notify });
  latest.current = { act, notify };
  useEffect(() => {
    if (!enabled) return;
    const stops = [onRemoteAction((action) => latest.current.act(action)), onPluginMessage((text) => latest.current.notify(text))];
    void Promise.all(stops).then(startPlugins).catch(() => undefined);
    return () => { for (const stop of stops) void stop.then((off) => off(), () => undefined); };
  }, [enabled]);
  useEffect(() => { if (enabled && (controlOn || control !== OFF)) void applyControl(controlOn); }, [controlOn, enabled]);

  // The position runs on by itself while playing: report it again only after a jump.
  const sent = useRef({ position: 0, at: 0, playing: false });
  const { positionSec, playing } = player;
  const now = performance.now();
  const expected = sent.current.position + (sent.current.playing ? (now - sent.current.at) / 1000 : 0);
  const jumps = useRef(0);
  if (Math.abs(positionSec - expected) > 2) jumps.current += 1;
  const { title, artist, album, durationSec, volume } = player;
  const jump = jumps.current;
  const position = useRef(positionSec);
  position.current = positionSec;
  useEffect(() => {
    if (!enabled) return;
    sent.current = { position: position.current, at: performance.now(), playing };
    void sendRemoteState({ playing, title, artist, album, durationSec, volume, positionSec: position.current }).catch(() => undefined);
  }, [album, artist, durationSec, enabled, jump, playing, title, volume]);
}
