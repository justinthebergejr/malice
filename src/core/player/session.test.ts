// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { Track } from '../library/types';
import { clearSession, readSession, savePosition, saveQueue } from './session';
import type { PlayerSnapshot } from './types';

const track = (n: number): Track => ({
  id: `yt:${String(n).padStart(11, '0')}`, title: `Song ${n}`, artist: 'A', album: null, durationSec: 200,
  source: 'youtube', artUrl: null, filePath: null, addedAt: 0,
});
const snapshot = (queue: Track[], index: number, extra: Partial<PlayerSnapshot> = {}): PlayerSnapshot => ({
  state: 'playing', track: queue[index], positionSec: 0, durationSec: 200, queue, index, queued: 0,
  shuffle: false, repeat: 'off', error: null, ...extra,
});

describe('saved session', () => {
  beforeEach(() => localStorage.clear());

  it('brings back the queue, place, position and modes', () => {
    const queue = [track(1), track(2), track(3)];
    saveQueue(snapshot(queue, 1, { queued: 1, shuffle: true, repeat: 'all' }), queue[1]);
    savePosition(queue[1].id, 42.9);
    expect(readSession()).toEqual({ queue, index: 1, positionSec: 42, queued: 1, shuffle: true, repeat: 'all' });
  });

  it('ignores a position that belongs to another song', () => {
    const queue = [track(1), track(2)];
    saveQueue(snapshot(queue, 0), queue[0]);
    savePosition(queue[1].id, 90);
    expect(readSession()?.positionSec).toBe(0);
  });

  it('trims a long queue around the current song', () => {
    const queue = Array.from({ length: 900 }, (_, n) => track(n));
    saveQueue(snapshot(queue, 400), queue[400]);
    const saved = readSession()!;
    expect(saved.queue).toHaveLength(351);
    expect(saved.queue[saved.index].id).toBe(queue[400].id);
  });

  it('drops damaged entries but keeps the current song', () => {
    const queue = [track(1), track(2), track(3)];
    localStorage.setItem('malice.session.queue', JSON.stringify({ queue: [{ id: 'bad' }, queue[1], queue[2]], index: 1 }));
    expect(readSession()).toMatchObject({ index: 0, queue: [{ id: queue[1].id }, { id: queue[2].id }] });
  });

  it('reads nothing from malformed or cleared storage', () => {
    localStorage.setItem('malice.session.queue', '{oops');
    expect(readSession()).toBeNull();
    saveQueue(snapshot([track(1)], 0), track(1));
    clearSession();
    expect(readSession()).toBeNull();
  });
});
