// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayerController } from '../../core/player/PlayerController';
import type { PlayerSnapshot } from '../../core/player/types';
import { useRecovery } from './useRecovery';

const failed = (code: 'network' | 'resolve' | 'aborted', positionSec: number): PlayerSnapshot => ({
  state: 'error', positionSec, durationSec: 200, queue: [], index: 0, shuffle: false, repeat: 'off', error: { code, message: '' },
  track: { id: 'yt:abcdefghijk', title: '', artist: null, album: null, durationSec: 200, source: 'youtube', artUrl: null, filePath: null, addedAt: 0 },
});
const online = (value: boolean) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value);

describe('network recovery', () => {
  const play = vi.fn(async () => undefined);
  const player = { play } as unknown as PlayerController;
  let root: Root;
  let recovering = false;
  function Probe({ snapshot }: { snapshot: PlayerSnapshot }) { recovering = useRecovery(player, snapshot); return null; }
  const show = (snapshot: PlayerSnapshot) => act(async () => root.render(<Probe snapshot={snapshot} />));
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers();
    play.mockClear();
    online(true);
    root = createRoot(document.createElement('div'));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('retries a song interrupted part way', async () => {
    await show(failed('network', 40));
    expect(recovering).toBe(true);
    await act(async () => { vi.advanceTimersByTime(1000); });
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('gives up after five tries so the queue can move on', async () => {
    for (let n = 0; n < 5; n += 1) {
      await show(failed('network', 40));
      expect(recovering).toBe(true);
      await act(async () => { vi.advanceTimersByTime(30_000); });
      await show({ ...failed('network', 40), state: 'loading', error: null });
    }
    await show(failed('network', 40));
    expect(play).toHaveBeenCalledTimes(5);
    expect(recovering).toBe(false);
  });

  it('leaves an unavailable song to the skip rule, and a cancelled one alone', async () => {
    await show(failed('resolve', 0));
    expect(recovering).toBe(false);
    await show(failed('aborted', 40));
    expect(recovering).toBe(false);
  });

  it('waits while offline, then retries once the connection is back', async () => {
    online(false);
    await show(failed('resolve', 0));
    expect(recovering).toBe(true);
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(play).not.toHaveBeenCalled();
    online(true);
    await act(async () => { window.dispatchEvent(new Event('online')); });
    expect(recovering).toBe(true);
    await act(async () => { vi.advanceTimersByTime(3000); });
    expect(play).toHaveBeenCalledTimes(1);
  });
});
