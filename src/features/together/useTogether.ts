import { useEffect, useRef, useSyncExternalStore } from 'react';
import { musicTrack, type MusicItem } from '../../core/music/types';
import type { PlayerController } from '../../core/player/PlayerController';
import { guestStep, type HostState } from '../../core/together/protocol';
import { TogetherSession, type TogetherView } from '../../core/together/session';

const HEARTBEAT_MS = 5000;
const NONE: TogetherView = { role: null, people: 0, connecting: false };
interface Store { view: TogetherView; open: boolean }
let store: Store = { view: NONE, open: false };
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
function set(patch: Partial<Store>) { store = { ...store, ...patch }; for (const listener of listeners) listener(); }
let hear: (state: HostState, ahead: number) => void = () => undefined;

export const together = new TogetherSession((view) => set({ view }), (state, ahead) => hear(state, ahead));
export const useTogetherStore = () => useSyncExternalStore(subscribe, () => store, () => store);
export const showTogether = (open: boolean) => set({ open });

/** Shares what the host plays; a guest's player follows it. */
export function useTogether(player: PlayerController, now: {
  item: MusicItem | null; playing: boolean; loading: boolean; rate: number;
  /** False while a music video's own audio plays: its position isn't the song's. */
  aligned: boolean; positionSec: number;
}): { guest: boolean } {
  const { view } = useTogetherStore();
  const latest = useRef(now);
  latest.current = now;
  const before = useRef<HostState | null>(null);

  hear = (state, ahead) => {
    const mine = latest.current;
    const step = guestStep(before.current, state, {
      songId: mine.item?.id ?? null, playing: mine.playing || mine.loading, positionSec: mine.loading ? NaN : player.currentTime(), rate: mine.rate,
    }, ahead, Date.now());
    before.current = state;
    if (!step) return;
    if (step.do === 'song') {
      const track = musicTrack(step.song);
      void player.playTrack(track, [track], 0, step.at).then(() => { if (!before.current?.playing) player.pause(); }, () => undefined);
    } else if (step.do === 'pause') player.pause();
    else {
      if (step.at !== null) player.seek(step.at);
      if (step.do === 'play') void player.play();
    }
  };
  useEffect(() => { if (view.role !== 'guest') before.current = null; }, [view.role]);

  // The host reports every change at once, jumps included, and otherwise every few seconds.
  const hosting = view.role === 'host';
  const id = now.item?.id ?? null;
  const seen = useRef({ position: 0, at: 0 });
  const clock = performance.now();
  const expected = seen.current.position + (now.playing ? ((clock - seen.current.at) / 1000) * now.rate : 0);
  const jumps = useRef(0);
  if (Math.abs(now.positionSec - expected) > 1.5) jumps.current += 1;
  seen.current = { position: now.positionSec, at: clock };
  const jump = jumps.current;
  useEffect(() => {
    if (!hosting) return;
    const share = () => {
      const { item, playing, rate, aligned } = latest.current;
      together.share({ song: item && /^[\w-]{11}$/u.test(item.id) ? item : null, playing, positionSec: aligned ? player.currentTime() : null, rate, at: Date.now() });
    };
    share();
    const timer = setInterval(share, HEARTBEAT_MS);
    return () => clearInterval(timer);
  }, [hosting, id, jump, now.aligned, now.playing, now.rate, player]);
  return { guest: view.role === 'guest' };
}
