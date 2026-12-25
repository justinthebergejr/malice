import { useCallback, useEffect, useRef, useState } from 'react';
import { homeMusic } from '../../core/platform/music';
import { readHome, writeHome } from '../../core/music/startupCache';
import type { HomeChip, HomeShelf } from '../../core/music/types';

const MAX_SHELVES = 80;

/**
 * The YouTube Music home. Reloads when the account changes (signed-in homes are
 * personal) or a mood chip is chosen; further shelves load on demand.
 */
export function useHome(enabled: boolean, connected: boolean, settled = true) {
  // The last run's home, shown until the fresh one arrives.
  const [cached] = useState(readHome);
  const [chip, setChip] = useState<string | null>(null);
  const [chips, setChips] = useState<HomeChip[]>(cached?.chips ?? []);
  const [shelves, setShelves] = useState<HomeShelf[]>(cached?.shelves ?? []);
  const [continuation, setContinuation] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  const signedIn = useRef(connected);
  signedIn.current = connected;
  const load = useCallback(async (params: string | null, cursor: string | null) => {
    const token = cursor ? generation.current : ++generation.current;
    setBusy(true);
    setError(null);
    try {
      const page = await homeMusic(params, cursor);
      if (token !== generation.current) return;
      if (!cursor) {
        setShelves(page.shelves);
        if (!params && page.shelves.length) writeHome({ signedIn: signedIn.current, chips: page.chips, shelves: page.shelves });
        if (page.chips.length) setChips(page.chips);
        setContinuation(page.shelves.length && page.continuation !== cursor ? page.continuation : null);
      } else {
        setShelves((current) => [...current, ...page.shelves].slice(0, MAX_SHELVES));
        setContinuation(page.shelves.length && page.continuation !== cursor ? page.continuation : null);
      }
    } catch (failure) {
      if (token === generation.current) setError(failure instanceof Error ? failure.message : 'Music unavailable');
    } finally {
      if (token === generation.current) setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled || !settled) return;
    void load(chip, null);
  }, [enabled, connected, settled, chip, load]);
  // Signed out since the last run: its personal shelves don't stay on screen.
  useEffect(() => {
    if (settled && !connected && cached?.signedIn) setShelves((current) => (current === cached.shelves ? [] : current));
  }, [cached, connected, settled]);

  return {
    chips, chip, shelves, busy, error,
    choose: (params: string | null) => { setChip(params); setShelves([]); setContinuation(null); },
    more: continuation && !busy && shelves.length < MAX_SHELVES ? () => void load(chip, continuation) : null,
    retry: () => void load(chip, null),
  };
}
