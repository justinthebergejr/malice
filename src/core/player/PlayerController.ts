import { fadeInBars, type TrackShape } from '../audio/shape';
import type { Track } from '../library/types';
import type {
  PlayerControllerOptions,
  PlayerError,
  PlayerErrorCode,
  PlayerSnapshot,
  PlayerState,
  RepeatMode,
  RestoredQueue,
} from './types';

export type {
  PlayerControllerOptions,
  PlayerError,
  PlayerErrorCode,
  PlayerSnapshot,
  PlayerState,
  RepeatMode,
  RestoredQueue,
} from './types';

/** WebKit mis-parses fragmented MP4 when it is streamed; a complete Blob avoids that. */
const MAX_BLOB_BYTES = 64 * 1024 * 1024;

const DURATION_TOLERANCE = 0.05;

interface PreparedSource {
  src: string;
  objectUrl: string | null;
}

/**
 * Own the one audio element and every playback decision.
 *
 * Plain TypeScript on purpose: React subscribes to the snapshot with
 * `useSyncExternalStore` and never creates or touches an audio element.
 */
export const MIN_RATE = 0.5;
export const MAX_RATE = 2;

export class PlayerController {
  private readonly engine: PlayerControllerOptions['engine'];
  private readonly resolveSource: PlayerControllerOptions['resolveSource'];
  /** The element playing now; swaps with `spare` when one song crossfades into the next. */
  private element: HTMLAudioElement;
  private readonly listeners = new Set<() => void>();

  private state: PlayerState = 'idle';
  private current: Track | null = null;
  private queue: Track[] = [];
  private index = -1;
  private shuffleOn = false;
  /** The queue's order before shuffle reordered it, to put back when shuffle turns off. */
  private unshuffled: Track[] | null = null;
  /**
   * Entries the listener queued (Play next / Add to queue). They are copies, so each one is
   * a distinct entry even when the same song is also in the album or playlist playing.
   */
  private readonly queuedEntries = new WeakSet<Track>();
  /** When Previous last restarted a song, so a second press goes back a song. */
  private restartedAt = 0;
  private repeatMode: RepeatMode = 'off';
  private position = 0;
  private duration = 0;
  private error: PlayerError | null = null;

  private snapshot: PlayerSnapshot;
  private token = 0;
  private disposed = false;
  private objectUrl: string | null = null;
  private preparation: AbortController | null = null;
  private lastLoggedElementDuration = 0;
  private sourceReady = false;
  private rate = 1;
  // ---- Crossfade / gapless: the next song preloaded on a second element --------------
  private spare: HTMLAudioElement | null = null;
  private spareObjectUrl: string | null = null;
  private spareFor: { index: number; track: Track; ready: boolean } | null = null;
  private spareToken = 0;
  /** The previous song, still fading out after a crossfade. */
  private fading: { element: HTMLAudioElement; objectUrl: string | null; timer: number } | null = null;
  private crossfadeSec = 0;
  private gapless = false;
  private smart = false;
  private readonly analyze: PlayerControllerOptions['analyze'];
  private readonly shapes = new WeakMap<Track, TrackShape | null>();
  private currentUrl: string | null = null;
  private spareUrl: string | null = null;
  private readonly durationHint: (track: Track) => number;
  private stopAfterCurrent = false;
  /** When the watchdog last ran: a long gap means the computer slept, not that audio stalled. */
  private lastWatch = 0;

  constructor(options: PlayerControllerOptions) {
    this.engine = options.engine;
    this.resolveSource = options.resolveSource;
    this.durationHint = options.durationHint ?? (() => 0);
    this.analyze = options.analyze;
    this.element = new Audio();
    this.element.crossOrigin = 'anonymous';
    this.element.preload = 'auto';

    // Exactly once, in the constructor. A second attach on another element would throw
    // (createMediaElementSource is once per element) and leave that element silent.
    this.engine.attach(this.element);
    this.bindElement();

    this.snapshot = this.buildSnapshot();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): PlayerSnapshot => this.snapshot;

  /**
   * The audio element's exact position, for followers such as the muted music-video
   * layer. Snapshots update only on `timeupdate`, too coarse to keep video in sync.
   */
  currentTime = (): number => {
    if (!this.sourceReady || !Number.isFinite(this.element.currentTime)) return this.position;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    // Mid-seek, WebKit can still report the old position (or a keyframe before the target)
    // until 'seeked': show where the listener asked to go, not a jump backwards.
    if (this.seekTarget !== null) {
      this.clock = { media: this.seekTarget, at: now, shown: this.seekTarget };
      return this.seekTarget;
    }
    const media = this.element.currentTime;
    const clock = this.clock;
    if (this.element.paused || this.element.seeking || this.state !== 'playing') {
      this.clock = { media, at: now, shown: media };
      return media;
    }
    // WebKit only refreshes `currentTime` every ~100 ms, so lyrics and the video stepped
    // instead of gliding. Between refreshes, run the clock forward from the last value;
    // when the element reports a new one, re-anchor there.
    if (media !== clock.media) this.clock = { media, at: now, shown: clock.shown };
    const anchor = this.clock;
    const elapsed = Math.min(0.25, ((now - anchor.at) / 1000) * this.rate);
    let value = anchor.media + elapsed;
    // Never step backwards by a hair (a late refresh); a real jump (seek, stall) goes through.
    if (value < anchor.shown && anchor.shown - value < 0.3) value = anchor.shown;
    this.clock.shown = value;
    return value;
  };

  private clock = { media: 0, at: 0, shown: 0 };
  /** Where a seek is heading, until the element reports it done. */
  private seekTarget: number | null = null;
  private endTimer: number | null = null;
  /** End-of-song watchdog: the last position and when it last moved. */
  private lastMove = { position: -1, at: 0 };

  /** Playback speed for every track (0.5–2×), pitch kept. A new source keeps it too. */
  setPlaybackRate = (rate: number): void => {
    if (!Number.isFinite(rate)) return;
    this.rate = Math.min(MAX_RATE, Math.max(MIN_RATE, Math.round(rate * 100) / 100));
    this.applyRate();
  };

  playbackRate = (): number => this.rate;

  private applyRate(target: HTMLAudioElement = this.element): void {
    const element = target as HTMLAudioElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean };
    element.preservesPitch = true;
    element.webkitPreservesPitch = true;
    element.defaultPlaybackRate = this.rate;
    element.playbackRate = this.rate;
  }

  /** Start a particular occurrence; repeated tracks keep their place in collections. */
  async playQueue(queue: Track[], index = 0): Promise<void> {
    if (!Number.isInteger(index) || index < 0 || index >= queue.length) return;
    if (this.shuffleOn && queue.length > 1) {
      // Shuffle fixes one order up front: the chosen song first, the rest shuffled once.
      // Next and Previous then walk that order, so going back finds the same songs.
      this.unshuffled = queue.slice();
      const order = [queue[index], ...shuffled([...queue.slice(0, index), ...queue.slice(index + 1)])];
      await this.playTrack(order[0], order, 0);
      return;
    }
    this.unshuffled = null;
    await this.playTrack(queue[index], queue, index);
  }

  /**
   * Swap the current queue entry for another source of the same song (its music video's
   * own audio, or back to the album track) and continue from `atSec`.
   */
  async replaceCurrent(track: Track, atSec: number): Promise<void> {
    if (this.disposed || !this.current) return;
    const queue = this.queue.slice();
    const index = this.index >= 0 && this.index < queue.length ? this.index : 0;
    queue[index] = track;
    // Shuffled: the original order keeps this song in its place under its new source.
    if (this.unshuffled) {
      const original = this.unshuffled.indexOf(this.queue[index]);
      if (original >= 0) this.unshuffled = this.unshuffled.map((entry, at) => (at === original ? track : entry));
    }
    const resume = this.state === 'playing' || this.state === 'loading';
    await this.playTrack(track, queue, index, Math.max(0, atSec));
    if (!resume && this.state === 'playing') this.pause();
  }

  async playTrack(track: Track, queue?: Track[], queueIndex?: number, startAt = 0): Promise<void> {
    if (this.disposed) return;

    const token = ++this.token;
    this.sourceReady = false;
    this.abortPreparation();
    // A song chosen directly: nothing preloaded or fading out applies any more.
    this.dropSpare();
    this.endFade();
    this.lane(this.element, 1);
    const preparation = new AbortController();
    this.preparation = preparation;

    // Stop the previous track while the new one resolves, so track switching never
    // leaves the old audio playing underneath a "loading" state.
    this.element.pause();

    // Starts inside the caller's user gesture. Awaiting resolveSource first would lose
    // the gesture for a YouTube track that takes a second or two to resolve.
    const resumed = this.engine.resume();
    // If a resolver/error path returns before we await this, do not leak a rejection.
    resumed.catch(() => undefined);

    this.replaceQueue(track, queue, queueIndex);
    this.current = track;
    this.sourceReady = false;
    this.state = 'loading';
    this.position = startAt;
    this.duration = track.durationSec > 0 ? track.durationSec : 0;
    this.error = null;
    this.lastLoggedElementDuration = 0;
    this.emit();

    let resolvedUrl: string;
    try {
      resolvedUrl = await this.resolveSource(track);
    } catch (error) {
      if (!this.isCurrent(token)) return;
      this.fail('resolve', describe(error));
      return;
    }
    if (!this.isCurrent(token)) return;

    let prepared: PreparedSource;
    try {
      prepared = await this.prepareSource(resolvedUrl, preparation.signal);
    } catch (error) {
      if (!this.isCurrent(token) || preparation.signal.aborted) return;
      this.fail('resolve', describe(error));
      return;
    }
    if (!this.isCurrent(token)) {
      if (prepared.objectUrl) URL.revokeObjectURL(prepared.objectUrl);
      return;
    }

    try {
      await resumed;
    } catch (error) {
      if (!this.isCurrent(token)) {
        if (prepared.objectUrl) URL.revokeObjectURL(prepared.objectUrl);
        return;
      }
      if (prepared.objectUrl) URL.revokeObjectURL(prepared.objectUrl);
      this.fail('unknown', `audio context could not start: ${describe(error)}`);
      return;
    }
    if (!this.isCurrent(token)) {
      if (prepared.objectUrl) URL.revokeObjectURL(prepared.objectUrl);
      return;
    }

    this.attachSource(prepared.src, prepared.objectUrl);
    this.currentUrl = prepared.src;
    this.sourceReady = true;
    if (startAt > 0) {
      this.element.currentTime = startAt;
      this.position = startAt;
    }
    try {
      await this.element.play();
    } catch (error) {
      if (!this.isCurrent(token)) return;
      this.fail(isAbortError(error) ? 'aborted' : 'unknown', describe(error));
    }
  }

  async play(): Promise<void> {
    if (this.disposed || !this.current || this.state === 'loading') return;
    // After a failure or a restored session, Play loads a fresh source and carries on from
    // where the song was.
    if (!this.sourceReady || this.state === 'error') {
      await this.playTrack(this.current, this.queue, this.index, this.resumePoint());
      return;
    }
    const token = ++this.token;
    try {
      await this.engine.resume();
      if (!this.isCurrent(token)) return;
      if (this.state === 'ended' || this.element.ended) {
        this.element.currentTime = 0;
        this.position = 0;
      }
      await this.element.play();
    } catch (error) {
      if (!this.isCurrent(token)) return;
      this.fail(isAbortError(error) ? 'aborted' : 'unknown', describe(error));
    }
  }

  pause(): void {
    if (this.disposed || !this.current) return;
    const loading = this.state === 'loading';
    this.token += 1;
    if (loading) {
      this.abortPreparation();
    }
    this.element.pause();
    this.endFade();
    if (this.state === 'playing' || loading) {
      this.state = 'paused';
      // Still loading: keep the place it was going to start from.
      if (!loading) this.position = this.element.currentTime;
      this.emit();
    }
  }

  /** Where Play should pick the song up; a song within 2 s of its end starts over. */
  private resumePoint(): number {
    if (this.duration > 0 && this.position >= this.duration - 2) return 0;
    return Math.max(0, this.position);
  }

  /**
   * Put back a saved queue, paused, without loading any audio: Play fetches the song then.
   * Does nothing once something has been played.
   */
  restore(saved: RestoredQueue): void {
    if (this.disposed || this.current) return;
    const track = saved.queue[saved.index];
    if (!track) return;
    this.queue = saved.queue.slice();
    this.index = saved.index;
    this.current = track;
    this.repeatMode = saved.repeat;
    this.shuffleOn = saved.shuffle;
    for (const entry of this.queue.slice(saved.index + 1, saved.index + 1 + saved.queued)) this.queuedEntries.add(entry);
    this.duration = track.durationSec > 0 ? track.durationSec : 0;
    this.position = Math.max(0, saved.positionSec);
    this.state = 'paused';
    this.emit();
  }

  /** Stop when the current song ends instead of going on to the next (sleep timer). */
  setStopAfterCurrent(on: boolean): void {
    this.stopAfterCurrent = on;
    if (on) this.dropSpare();
  }

  /** Fade out over `seconds`, then pause (sleep timer). Any other action cancels the fade. */
  async fadeOutAndPause(seconds: number): Promise<void> {
    if (this.disposed || this.state !== 'playing') return;
    const element = this.element;
    const token = this.token;
    this.lane(element, 0, seconds);
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    if (this.isCurrent(token) && this.element === element && this.state === 'playing') this.pause();
    this.lane(element, 1);
  }

  /**
   * Insert tracks without interrupting playback. The listener's queue sits between the
   * current song and Up Next: `next` puts tracks at its front, `end` behind what is already
   * queued (still before Up Next). `append` adds to the very end as part of Up Next (radio).
   * With nothing loaded, start playing the first inserted track.
   */
  async enqueue(tracks: Track[], position: 'next' | 'end' | 'append'): Promise<void> {
    if (this.disposed || tracks.length === 0) return;
    if (!this.current) {
      await this.playQueue(tracks, 0);
      return;
    }
    let added = tracks;
    let at = this.queue.length;
    if (position !== 'append') {
      added = tracks.map((track) => ({ ...track }));
      for (const entry of added) this.queuedEntries.add(entry);
      at = this.index + 1 + (position === 'end' ? this.queuedCount() : 0);
    }
    this.queue = [...this.queue.slice(0, at), ...added, ...this.queue.slice(at)];
    this.emit();
  }

  /** The listener-queued songs waiting right after the current one. */
  private queuedCount(): number {
    let count = 0;
    while (this.index + 1 + count < this.queue.length && this.queuedEntries.has(this.queue[this.index + 1 + count])) count += 1;
    return count;
  }

  /**
   * Move an upcoming song (dragged in the queue). `to` is the position it should end up
   * before, counted in the current queue. `section` says where it was dropped: `queue`
   * makes it one of the listener's queued songs (kept right after the current one),
   * `upnext` makes it part of Up Next.
   */
  moveUpcoming(from: number, to: number, section: 'queue' | 'upnext'): void {
    if (this.disposed || from <= this.index || from >= this.queue.length) return;
    const queue = [...this.queue];
    const [track] = queue.splice(from, 1);
    let at = to > from ? to - 1 : to;
    this.queue = queue;
    const queuedEnd = this.index + 1 + this.queuedCount();
    if (section === 'queue') {
      this.queuedEntries.add(track);
      at = Math.min(Math.max(at, this.index + 1), queuedEnd);
    } else {
      this.queuedEntries.delete(track);
      at = Math.min(Math.max(at, queuedEnd), queue.length);
    }
    this.queue = [...queue.slice(0, at), track, ...queue.slice(at)];
    this.emit();
  }

  /** Take an upcoming song out of the queue. */
  removeUpcoming(position: number): void {
    if (this.disposed || position <= this.index || position >= this.queue.length) return;
    this.queue = this.queue.filter((_, at) => at !== position);
    this.emit();
  }

  /** Move an upcoming song to play right after the current one. */
  playNextFrom(position: number): void {
    this.moveUpcoming(position, this.index + 1, 'queue');
  }

  /** Drop everything after the current track; what has played and the current song stay. */
  clearUpcoming(): void {
    if (this.disposed || this.index + 1 >= this.queue.length) return;
    this.queue = this.queue.slice(0, this.index + 1);
    this.emit();
  }

  async next(): Promise<void> {
    if (this.disposed || this.queue.length === 0) return;
    const nextIndex = this.pickNextIndex();
    // Already loaded on the spare element: switch at once (a short fade avoids a click).
    if (nextIndex !== null && this.spareFor?.index === nextIndex && this.adoptSpare(0.15)) return;
    if (nextIndex === null) {
      this.pause();
      this.state = 'ended';
      this.emit();
      return;
    }
    await this.playTrack(this.queue[nextIndex], this.queue, nextIndex);
  }

  /**
   * More than 2 s into a song, Previous restarts it; a second press (or one in the first
   * 2 s) goes back a song. With nothing to go back to it restarts the song.
   */
  async previous(): Promise<void> {
    if (this.disposed || this.queue.length === 0) return;
    const now = Date.now();
    if (this.current && this.currentTime() > RESTART_WITHIN_SEC && now - this.restartedAt > RESTART_WITHIN_SEC * 1000) {
      this.restartedAt = now;
      this.seek(0);
      return;
    }
    this.restartedAt = 0;

    const candidate = this.index - 1;
    if (candidate >= 0) {
      await this.playTrack(this.queue[candidate], this.queue, candidate);
      return;
    }
    if (this.repeatMode === 'all' && this.queue.length > 1) {
      await this.playTrack(this.queue[this.queue.length - 1], this.queue, this.queue.length - 1);
      return;
    }

    // At the start: restart the current track rather than doing nothing.
    this.seek(0);
  }

  seek(sec: number): void {
    if (this.disposed || !this.current || !Number.isFinite(sec)) return;
    const elementDuration = Number.isFinite(this.element.duration) ? this.element.duration : 0;
    const maximum = this.duration > 0 ? this.duration : elementDuration;
    const target = maximum > 0 ? Math.min(Math.max(0, sec), maximum) : Math.max(0, sec);
    this.seekTarget = target;
    this.clock = { media: target, at: typeof performance !== 'undefined' ? performance.now() : Date.now(), shown: target };
    // The scrubber and lyrics move at once; 'seeked' confirms (or corrects) the position.
    this.position = target;
    this.element.currentTime = target;
    this.emit();
  }

  setVolume(value: number): void {
    const clamped = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
    this.engine.setVolume(clamped);
  }

  /**
   * Turning shuffle on shuffles what is up next once (played songs and the current one
   * stay put). Turning it off puts the queue back in its original order around the current
   * song; songs added while shuffled go at the end.
   */
  setShuffle(on: boolean): void {
    if (this.shuffleOn === on) return;
    this.shuffleOn = on;
    // The listener's own queue stays in front, in its order, either way.
    const head = this.index + 1;
    const queued = this.queue.slice(head, head + this.queuedCount());
    if (on) {
      this.unshuffled = this.queue.slice();
      if (this.index >= 0) this.queue = [...this.queue.slice(0, head), ...queued, ...shuffled(this.queue.slice(head + queued.length))];
    } else if (this.unshuffled) {
      this.queue = [...this.queue.slice(0, head), ...this.queue.slice(head + queued.length)];
      const original = this.unshuffled;
      const rank = (track: Track) => {
        const same = original.indexOf(track);
        if (same >= 0) return same;
        const byId = original.findIndex((candidate) => candidate.id === track.id);
        return byId >= 0 ? byId : Number.MAX_SAFE_INTEGER;
      };
      const current = this.current;
      this.queue = this.queue.map((track, position) => ({ track, position, rank: rank(track) }))
        .sort((a, b) => a.rank - b.rank || a.position - b.position).map(({ track }) => track);
      if (current) this.index = Math.max(0, this.queue.indexOf(current));
      this.queue = [...this.queue.slice(0, this.index + 1), ...queued, ...this.queue.slice(this.index + 1)];
      this.unshuffled = null;
    }
    this.emit();
  }

  setRepeat(mode: RepeatMode): void {
    if (this.repeatMode === mode) return;
    this.repeatMode = mode;
    this.emit();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.token += 1;
    this.abortPreparation();
    this.dropSpare();
    this.endFade();
    this.unbindElement();

    try {
      this.element.pause();
    } catch {
      // A detached element can reject pause() in some engines; teardown is best effort.
    }
    this.element.removeAttribute('src');
    this.element.load();

    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }

    this.listeners.clear();
    this.current = null;
    this.queue = [];
    this.index = -1;
    this.position = 0;
    this.duration = 0;
    this.error = null;
    this.state = 'idle';
    this.snapshot = this.buildSnapshot();
  }

  private bindElement(): void {
    // A stalled element sends no 'timeupdate', so the end watchdog also ticks on its own.
    if (typeof window !== 'undefined') this.endTimer = window.setInterval(() => { if (!this.disposed) { this.watchStall(); this.watchEnd(); } }, 1000);
    this.element.addEventListener('play', this.onPlay);
    this.element.addEventListener('pause', this.onPause);
    this.element.addEventListener('timeupdate', this.onTimeUpdate);
    this.element.addEventListener('seeked', this.onSeeked);
    this.element.addEventListener('loadedmetadata', this.onLoadedMetadata);
    this.element.addEventListener('durationchange', this.onDurationChange);
    this.element.addEventListener('ended', this.onEnded);
    this.element.addEventListener('error', this.onError);
  }

  private unbindElement(): void {
    if (this.endTimer !== null) { window.clearInterval(this.endTimer); this.endTimer = null; }
    this.element.removeEventListener('play', this.onPlay);
    this.element.removeEventListener('pause', this.onPause);
    this.element.removeEventListener('timeupdate', this.onTimeUpdate);
    this.element.removeEventListener('seeked', this.onSeeked);
    this.element.removeEventListener('loadedmetadata', this.onLoadedMetadata);
    this.element.removeEventListener('durationchange', this.onDurationChange);
    this.element.removeEventListener('ended', this.onEnded);
    this.element.removeEventListener('error', this.onError);
  }

  private readonly onPlay = (): void => {
    if (this.disposed || !this.sourceReady) return;
    this.state = 'playing';
    this.error = null;
    this.position = this.element.currentTime;
    this.refreshDuration();
    this.emit();
  };

  private readonly onPause = (): void => {
    if (this.disposed) return;
    if (this.state === 'ended' || this.state === 'idle' || this.state === 'loading') return;
    // Reaching the end fires 'pause' just before 'ended': that is the song finishing, not the user pausing.
    if (this.element.ended) return;
    this.state = 'paused';
    this.position = this.element.currentTime;
    this.emit();
  };

  private readonly onTimeUpdate = (): void => {
    if (this.disposed || !this.sourceReady) return;
    if (this.seekTarget !== null && !this.element.seeking) this.seekTarget = null;
    if (this.seekTarget !== null) return;
    this.position = this.element.currentTime;
    if (this.duration === 0) this.refreshDuration();
    this.emit();
    this.watchEnd();
    this.maybeTransition();
  };

  private readonly onSeeked = (): void => {
    if (this.disposed) return;
    this.seekTarget = null;
    this.position = this.element.currentTime;
    this.clock = { media: this.position, at: typeof performance !== 'undefined' ? performance.now() : Date.now(), shown: this.position };
    this.emit();
  };

  /**
   * 'ended' does not always fire: WebKit has kept "playing" past the end of a progressive
   * stream, so the queue never advanced. A song with a known length that runs 2 s past it,
   * or sits stalled within 2 s of its end for 3 s, is finished. Songs without metadata
   * (the music-video audio swap) rely on 'ended' alone.
   */
  private watchEnd(): void {
    const known = this.knownDuration();
    if (this.state !== 'playing' || known <= 0) return;
    const position = this.element.currentTime;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (position !== this.lastMove.position) this.lastMove = { position, at: now };
    const past = position >= known + 2;
    const stalledAtEnd = position >= known - 2 && now - this.lastMove.at > 3000;
    if (past || stalledAtEnd) {
      console.info(`[player] ended by watchdog at ${position.toFixed(1)}s of ${known}s`);
      this.onEnded();
    }
  }

  /**
   * A dropped connection can leave the element "playing" with nothing arriving and no
   * 'error' event. Half a minute without moving counts as a failure, so it can be retried.
   */
  private watchStall(): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const slept = now - this.lastWatch > 5000;
    this.lastWatch = now;
    if (this.state !== 'playing' || !this.sourceReady) return;
    const position = this.element.currentTime;
    if (slept || position !== this.lastMove.position) { this.lastMove = { position, at: now }; return; }
    if (now - this.lastMove.at < STALL_MS) return;
    this.position = position;
    this.sourceReady = false;
    this.element.pause();
    this.fail('network', 'playback stalled');
  }

  private readonly onLoadedMetadata = (): void => {
    if (this.disposed) return;
    this.refreshDuration();
    this.emit();
  };

  private readonly onDurationChange = (): void => {
    if (this.disposed) return;
    this.refreshDuration();
    this.emit();
  };

  private readonly onEnded = (): void => {
    // 'paused' too: a 'pause' event can land just before 'ended' at the end of a song.
    if (this.disposed || !this.sourceReady || (this.state !== 'playing' && this.state !== 'paused')) return;
    this.state = 'ended';
    this.position = this.duration > 0 ? this.duration : this.element.currentTime;
    this.emit();

    if (this.stopAfterCurrent) {
      this.stopAfterCurrent = false;
      return;
    }
    if (this.repeatMode === 'one') {
      void this.replayCurrent();
      return;
    }
    // Gapless: the next song is already loaded and starts in the same instant.
    if (this.adoptSpare(0)) return;
    if (this.repeatMode === 'all' || this.index < this.queue.length - 1) {
      void this.next();
    }
  };

  private readonly onError = (): void => {
    if (this.disposed || !this.sourceReady) return;
    const mediaError = this.element.error;
    const code: PlayerErrorCode =
      mediaError?.code === 1 ? 'aborted' : mediaError?.code === 2 ? 'network' : mediaError?.code === 3 ? 'decode' : 'unknown';
    const detail = mediaError?.message || (mediaError ? `audio error ${mediaError.code}` : 'audio element failed');
    this.fail(code, detail);
  };

  private async replayCurrent(): Promise<void> {
    if (this.disposed || !this.current) return;
    const token = ++this.token;
    this.element.currentTime = 0;
    this.position = 0;
    this.state = 'loading';
    this.error = null;
    this.emit();
    await this.startElement(token);
  }

  private async startElement(token: number): Promise<void> {
    try {
      await this.engine.resume();
      if (!this.isCurrent(token)) return;
      await this.element.play();
    } catch (error) {
      if (!this.isCurrent(token)) return;
      this.fail(isAbortError(error) ? 'aborted' : 'unknown', describe(error));
    }
  }

  private async prepareSource(url: string, signal: AbortSignal): Promise<PreparedSource> {
    // The local media server handles Range requests and serves streams while they
    // download. Copying the whole file into a blob first would wait for the entire
    // download and keep every song in WebView2 memory.
    if (/^http:\/\/127\.0\.0\.1:\d+\//u.test(url)) return { src: url, objectUrl: null };
    try {
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const declared = Number(response.headers.get('content-length') ?? 0);
      if (declared > MAX_BLOB_BYTES) return { src: url, objectUrl: null };

      const blob = await response.blob();
      if (blob.size > MAX_BLOB_BYTES) return { src: url, objectUrl: null };

      const objectUrl = URL.createObjectURL(blob);
      return { src: objectUrl, objectUrl };
    } catch (error) {
      if (signal.aborted) throw error;
      console.info(`[player] blob load failed, using direct source: ${describe(error)}`);
      return { src: url, objectUrl: null };
    }
  }

  private attachSource(src: string, objectUrl: string | null): void {
    const previousObjectUrl = this.objectUrl;
    this.seekTarget = null;
    this.lastMove = { position: -1, at: 0 };
    this.element.src = src;
    this.element.load();
    // load() resets the rate to the default; keep the listener's speed.
    this.applyRate();
    this.objectUrl = objectUrl;

    // Revoke only after the new source is attached. Revoking first can abort the load
    // that is still current.
    if (previousObjectUrl) URL.revokeObjectURL(previousObjectUrl);
  }

  private replaceQueue(track: Track, queue?: Track[], queueIndex?: number): void {
    const list = queue && queue.length > 0 ? queue.slice() : [track];
    let index = queueIndex !== undefined && Number.isInteger(queueIndex)
      && list[queueIndex]?.id === track.id ? queueIndex : list.findIndex((candidate) => candidate.id === track.id);
    if (index === -1) {
      list.unshift(track);
      index = 0;
    }
    list[index] = track;
    this.queue = list;
    this.index = index;
  }

  /** Crossfade length in seconds (0: off) and gapless starts. */
  setTransitions(crossfadeSec: number, gapless: boolean, smart = false): void {
    this.smart = smart;
    this.crossfadeSec = Number.isFinite(crossfadeSec) ? Math.max(0, Math.min(12, crossfadeSec)) : 0;
    this.gapless = gapless;
    if (this.crossfadeSec === 0 && !gapless) this.dropSpare();
  }

  private lane(element: HTMLAudioElement, value: number, seconds = 0): void {
    (this.engine as { setLane?: (el: HTMLMediaElement, v: number, s?: number) => void }).setLane?.(element, value, seconds);
  }

  /** Near the end of a song, preload the next one; inside the crossfade window, start it. */
  private maybeTransition(): void {
    if (this.stopAfterCurrent || this.repeatMode === 'one' || this.state !== 'playing' || (!this.gapless && this.crossfadeSec <= 0)) return;
    const next = this.pickNextIndex();
    if (next === null || next === this.index) return;
    const raw = this.element.duration;
    const total = this.duration > 0 ? this.duration : Number.isFinite(raw) ? raw : 0;
    if (total <= 0) return;
    // Smart: fade out from the last sound rather than the end of the file, over whole bars.
    const smart = this.smart && this.crossfadeSec > 0;
    if (smart && this.element.currentTime > 10) void this.learnShape(this.current, this.currentUrl);
    const shape = smart && this.current ? this.shapes.get(this.current) ?? null : null;
    const fade = shape ? fadeInBars(this.crossfadeSec, shape.bpm) : this.crossfadeSec;
    const remaining = (shape ? Math.min(total, shape.end) : total) - this.element.currentTime;
    const track = this.queue[next];
    if ((!this.spareFor || this.spareFor.track !== track) && remaining <= this.crossfadeSec + 15) void this.prepareSpare(next);
    if (fade > 0 && remaining <= fade && total > fade * 2) this.adoptSpare(fade);
  }

  /** Measure a song once; a failure leaves it with an ordinary crossfade. */
  private async learnShape(track: Track | null, url: string | null): Promise<TrackShape | null> {
    if (!track || !url || !this.analyze) return null;
    const known = this.shapes.get(track);
    if (known !== undefined) return known;
    this.shapes.set(track, null);
    const shape = await this.analyze(url).catch(() => null);
    this.shapes.set(track, shape);
    return shape;
  }

  /** Seconds of audio ready ahead of the current position. */
  bufferedAhead = (): number => {
    const { buffered, currentTime } = this.element;
    for (let at = 0; at < (buffered?.length ?? 0); at += 1) {
      if (buffered.start(at) <= currentTime + 0.1 && buffered.end(at) > currentTime) return buffered.end(at) - currentTime;
    }
    return 0;
  };

  private async prepareSpare(index: number): Promise<void> {
    const track = this.queue[index];
    if (!track) return;
    const token = ++this.spareToken;
    this.spareFor = { index, track, ready: false };
    try {
      const url = await this.resolveSource(track);
      if (token !== this.spareToken) return;
      const prepared = await this.prepareSource(url, new AbortController().signal);
      if (token !== this.spareToken) { if (prepared.objectUrl) URL.revokeObjectURL(prepared.objectUrl); return; }
      if (this.fading) this.endFade();
      if (!this.spare) {
        this.spare = new Audio();
        this.spare.crossOrigin = 'anonymous';
        this.spare.preload = 'auto';
        this.engine.attach(this.spare);
      }
      const element = this.spare;
      this.lane(element, 0);
      if (this.spareObjectUrl) URL.revokeObjectURL(this.spareObjectUrl);
      this.spareObjectUrl = prepared.objectUrl;
      element.src = prepared.src;
      element.load();
      this.applyRate(element);
      await new Promise<void>((resolve) => {
        if (element.readyState >= 3) { resolve(); return; }
        const done = () => { element.removeEventListener('canplay', done); window.clearTimeout(timer); resolve(); };
        const timer = window.setTimeout(done, 20000);
        element.addEventListener('canplay', done);
      });
      if (token !== this.spareToken || this.spareFor?.track !== track) return;
      this.spareUrl = prepared.src;
      this.spareFor.ready = element.readyState >= 2;
      if (this.smart && this.crossfadeSec > 0) {
        const lead = (await this.learnShape(track, prepared.src))?.lead ?? 0;
        // Still waiting to play: start it at its first sound.
        if (lead > 0.2 && token === this.spareToken && this.spareFor?.track === track) element.currentTime = lead - 0.05;
      }
    } catch {
      if (token === this.spareToken) this.spareFor = null;
    }
  }

  /** Make the preloaded next song the current one, fading the old one out over `fadeSec`. */
  private adoptSpare(fadeSec: number): boolean {
    const spare = this.spare;
    const target = this.spareFor;
    if (this.disposed || !spare || !target?.ready || this.queue[target.index] !== target.track) return false;
    const old = this.element;
    const oldObjectUrl = this.objectUrl;
    this.unbindElement();
    this.token += 1;
    this.abortPreparation();
    this.element = spare;
    this.spare = null;
    this.spareFor = null;
    this.spareToken += 1;
    this.objectUrl = this.spareObjectUrl;
    this.spareObjectUrl = null;
    this.currentUrl = this.spareUrl;
    this.current = target.track;
    this.index = target.index;
    this.sourceReady = true;
    this.state = 'playing';
    this.error = null;
    this.position = 0;
    this.seekTarget = null;
    this.lastMove = { position: -1, at: 0 };
    this.clock = { media: 0, at: typeof performance !== 'undefined' ? performance.now() : Date.now(), shown: 0 };
    this.lastLoggedElementDuration = 0;
    this.duration = target.track.durationSec > 0 ? target.track.durationSec : 0;
    this.refreshDuration();
    this.bindElement();
    this.applyRate();
    this.lane(spare, fadeSec > 0 ? 0 : 1);
    void spare.play().catch((error: unknown) => { if (this.element === spare) this.fail('unknown', describe(error)); });
    if (fadeSec > 0) {
      this.lane(spare, 1, fadeSec);
      this.lane(old, 0, fadeSec);
    } else {
      this.lane(old, 0);
      old.pause();
    }
    const timer = typeof window !== 'undefined' ? window.setTimeout(() => this.endFade(), fadeSec * 1000 + 150) : 0;
    this.fading = { element: old, objectUrl: oldObjectUrl, timer };
    console.info(`[player] ${fadeSec > 0 ? `crossfaded (${fadeSec}s)` : 'gapless'} into ${target.track.id}`);
    this.emit();
    return true;
  }

  /** Stop the song fading out; its element becomes the spare for the next preload. */
  private endFade(): void {
    const fading = this.fading;
    if (!fading) return;
    this.fading = null;
    window.clearTimeout(fading.timer);
    try { fading.element.pause(); } catch { /* best effort */ }
    fading.element.removeAttribute('src');
    fading.element.load();
    if (fading.objectUrl) URL.revokeObjectURL(fading.objectUrl);
    this.lane(fading.element, 0);
    if (!this.spare) this.spare = fading.element;
  }

  /** Forget the preloaded next song. */
  private dropSpare(): void {
    this.spareToken += 1;
    this.spareFor = null;
    const spare = this.spare;
    if (!spare) return;
    try { spare.pause(); } catch { /* best effort */ }
    if (spare.getAttribute('src')) { spare.removeAttribute('src'); spare.load(); }
    if (this.spareObjectUrl) { URL.revokeObjectURL(this.spareObjectUrl); this.spareObjectUrl = null; }
  }

  private pickNextIndex(): number | null {
    if (this.queue.length === 1) return this.repeatMode === 'all' ? 0 : null;
    const candidate = this.index + 1;
    if (candidate < this.queue.length) return candidate;
    return this.repeatMode === 'all' ? 0 : null;
  }

  /** The track's metadata length, else the length its stream lookup reported. */
  private knownDuration(): number {
    const track = this.current;
    if (!track) return 0;
    if (track.durationSec > 0) return track.durationSec;
    const hint = this.durationHint(track);
    return Number.isFinite(hint) && hint > 0 ? hint : 0;
  }

  private refreshDuration(): void {
    const metadata = this.knownDuration();
    const raw = this.element.duration;
    const elementDuration = Number.isFinite(raw) && raw > 0 ? raw : 0;

    if (metadata > 0 && elementDuration > 0) {
      const ratio = elementDuration / metadata;
      if (ratio > 1 + DURATION_TOLERANCE || ratio < 1 - DURATION_TOLERANCE) {
        if (this.lastLoggedElementDuration !== elementDuration) {
          this.lastLoggedElementDuration = elementDuration;
          console.info(
            `[player] duration mismatch: element ${elementDuration.toFixed(1)}s vs metadata ${metadata.toFixed(1)}s — using metadata`,
          );
        }
      }
      this.duration = metadata;
      return;
    }

    this.duration = metadata > 0 ? metadata : elementDuration;
  }

  private isCurrent(token: number): boolean {
    return !this.disposed && token === this.token;
  }

  private fail(code: PlayerErrorCode, message: string): void {
    if (this.disposed) return;
    this.error = { code, message };
    this.state = 'error';
    this.emit();
  }

  private abortPreparation(): void {
    if (!this.preparation) return;
    this.preparation.abort();
    this.preparation = null;
  }

  private emit(): void {
    if (this.disposed) return;
    this.snapshot = this.buildSnapshot();
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch (error) {
        console.error('[player] subscriber failed', error);
      }
    }
  }

  private buildSnapshot(): PlayerSnapshot {
    return {
      state: this.state,
      track: this.current,
      positionSec: this.position,
      durationSec: this.duration,
      queue: this.queue.slice(),
      index: this.index,
      queued: this.queuedCount(),
      shuffle: this.shuffleOn,
      repeat: this.repeatMode,
      error: this.error,
    };
  }
}

/** Previous restarts the song after this many seconds into it. */
const RESTART_WITHIN_SEC = 2;

/** Playing without moving for this long is a dead connection. */
const STALL_MS = 30_000;

/** Fisher–Yates on a copy. */
function shuffled<T>(items: T[]): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
