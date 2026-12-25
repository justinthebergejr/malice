import type { TrackShape } from '../audio/shape';
import type { AudioEngine } from '../audio/AudioEngine';
import type { Track } from '../library/types';

export type PlayerState = 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'error';

export type RepeatMode = 'off' | 'one' | 'all';

export type PlayerErrorCode = 'resolve' | 'network' | 'decode' | 'aborted' | 'unknown';

export interface PlayerError {
  code: PlayerErrorCode;
  message: string;
}

export interface PlayerSnapshot {
  state: PlayerState;
  track: Track | null;
  positionSec: number;
  durationSec: number;
  queue: Track[];
  index: number;
  /** How many songs right after the current one were queued by the listener (shown as Queue, before Up Next). */
  queued?: number;
  shuffle: boolean;
  repeat: RepeatMode;
  error: PlayerError | null;
}

/** A queue saved by an earlier session. */
export interface RestoredQueue {
  queue: Track[];
  index: number;
  positionSec: number;
  /** Songs right after the current one that the listener had queued. */
  queued: number;
  shuffle: boolean;
  repeat: RepeatMode;
}

export interface PlayerControllerOptions {
  engine: AudioEngine;
  resolveSource: (track: Track) => Promise<string>;
  /** The source's own length for a track, once resolved, for tracks whose metadata has none. */
  /** Silence and tempo of a loaded source, for smart crossfades. */
  analyze?: (url: string) => Promise<TrackShape | null>;
  durationHint?: (track: Track) => number;
}