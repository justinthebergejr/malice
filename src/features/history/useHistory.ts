import { useEffect, useRef, useSyncExternalStore } from 'react';
import { getHistory, recordListen, subscribeHistory, type Play } from '../../core/history/history';
import { trackItem, type MusicItem } from '../../core/music/types';
import type { Track } from '../../core/library/types';

const NONE: Play[] = [];
export const useHistory = () => useSyncExternalStore(subscribeHistory, getHistory, () => NONE);

/** Adds up the time actually spent playing each song (seeking doesn't count) and records it. */
export function useListeningHistory(song: Track | null, playing: boolean, positionSec: number, restarts: number): void {
  const listened = useRef<{ item: MusicItem | null; seconds: number; last: number }>({ item: null, seconds: 0, last: 0 });
  const key = song ? `${song.id}|${restarts}` : null;
  const latest = useRef(song);
  latest.current = song;

  useEffect(() => {
    const item = latest.current ? trackItem(latest.current) : null;
    listened.current = { item, seconds: 0, last: 0 };
    const flush = () => {
      const { item: heard, seconds } = listened.current;
      if (heard) recordListen(heard, seconds);
      listened.current = { item: heard, seconds: 0, last: listened.current.last };
    };
    window.addEventListener('pagehide', flush);
    return () => { window.removeEventListener('pagehide', flush); flush(); };
  }, [key]);

  useEffect(() => {
    const state = listened.current;
    const step = positionSec - state.last;
    if (playing && step > 0 && step < 3) state.seconds += step;
    state.last = positionSec;
  }, [playing, positionSec]);
}
