import { useSyncExternalStore } from 'react';
import { getPlayerController } from '../../core/player';

/** Minutes offered in the player's menu. */
export const SLEEP_MINUTES = [15, 30, 45, 60, 90] as const;
const FADE_SEC = 8;

export type SleepTimer = { kind: 'off' } | { kind: 'song' } | { kind: 'time'; endsAt: number; minutes: number };

const OFF: SleepTimer = { kind: 'off' };
let timer: SleepTimer = OFF;
let poll: number | null = null;
let unwatch: (() => void) | null = null;
const listeners = new Set<() => void>();

function set(next: SleepTimer): void {
  timer = next;
  for (const listener of listeners) listener();
}

function stopWatching(): void {
  if (poll !== null) { window.clearInterval(poll); poll = null; }
  unwatch?.();
  unwatch = null;
}

export function setSleepTimer(choice: 'off' | 'song' | number): void {
  const player = getPlayerController();
  stopWatching();
  player.setStopAfterCurrent(choice === 'song');
  if (choice === 'off') { set(OFF); return; }
  if (choice === 'song') {
    set({ kind: 'song' });
    unwatch = player.subscribe(() => {
      if (player.getSnapshot().state !== 'ended') return;
      stopWatching();
      set(OFF);
    });
    return;
  }
  const endsAt = Date.now() + choice * 60_000;
  set({ kind: 'time', endsAt, minutes: choice });
  // Compare the clock rather than trust one long timeout: a hidden window throttles those.
  poll = window.setInterval(() => {
    if (Date.now() < endsAt) return;
    stopWatching();
    set(OFF);
    void player.fadeOutAndPause(FADE_SEC);
  }, 1000);
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function useSleepTimer(): SleepTimer {
  return useSyncExternalStore(subscribe, () => timer, () => OFF);
}

export function sleepLabel(value: SleepTimer, now = Date.now()): string {
  if (value.kind === 'off') return 'Off';
  if (value.kind === 'song') return 'End of song';
  return `${Math.max(1, Math.ceil((value.endsAt - now) / 60_000))} min`;
}
