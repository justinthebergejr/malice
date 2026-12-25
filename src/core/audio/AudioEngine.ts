/**
 * The single audio graph for the whole app.
 *
 * One AudioContext, one MediaElementAudioSourceNode per element, built once and
 * never rebuilt. Calling createMediaElementSource twice on the same element throws,
 * and a cross-origin media element that is connected here silently yields zeroes —
 * which is why every byte is served by the Rust loopback server with CORS headers.
 *
 * chain: <audio> -> source -> lane gain -> 10x biquad -> preamp -> parametric bands
 *        -> (crossfeed) -> gain -> (leveler) -> (limiter) -> analyser -> destination
 *
 * Stages in brackets are only connected while switched on.
 *
 * Two elements can be attached (the player's own and the one it crossfades into); each
 * has its own lane gain, so one fades out while the other fades in through the same EQ.
 */

import type { Band, Crossfeed, Curve } from './parametric';

export const EQ_BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export const EQ_Q = 1.1;
const LIMIT_DB = -1;
/** How much of the other channel each ear hears. */
/** How much of each side's low part moves across; 0.5 would make it mono. */
const CROSSFEED = { low: 0.17, medium: 0.24, high: 0.31 } as const;
const CROSSFEED_HZ = 700;

export class AudioEngine {
  readonly ctx: AudioContext;
  readonly analyser: AnalyserNode;

  private readonly filters: BiquadFilterNode[];
  private readonly gain: GainNode;
  private readonly leveler: DynamicsCompressorNode;
  private readonly makeup: GainNode;
  private leveling = false;
  private readonly preamp: GainNode;
  private readonly toneOut: GainNode;
  private bands: BiquadFilterNode[] = [];
  private crossfeed: { input: ChannelSplitterNode; output: ChannelMergerNode; take: GainNode[]; give: GainNode[] } | null = null;
  private crossfeedLevel: Crossfeed = 'off';
  private limiter: { input: DynamicsCompressorNode; output: GainNode } | null = null;
  private limiting = false;
  private readonly lanes = new Map<HTMLMediaElement, { source: MediaElementAudioSourceNode; lane: GainNode }>();
  private eqOn = true;
  private readonly gains: number[] = EQ_BANDS.map(() => 0);
  private readonly timeData: Uint8Array<ArrayBuffer>;

  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'playback' });
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.8;
    this.timeData = new Uint8Array(this.analyser.fftSize);

    this.filters = EQ_BANDS.map((frequency) => {
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'peaking';
      filter.frequency.value = frequency;
      filter.Q.value = EQ_Q;
      filter.gain.value = 0;
      return filter;
    });

    this.gain = this.ctx.createGain();
    this.gain.gain.value = 1;

    for (let i = 0; i < this.filters.length - 1; i += 1) {
      this.filters[i].connect(this.filters[i + 1]);
    }
    this.preamp = this.ctx.createGain();
    this.toneOut = this.ctx.createGain();
    this.filters[this.filters.length - 1].connect(this.preamp);
    this.preamp.connect(this.toneOut);
    this.toneOut.connect(this.gain);
    this.gain.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);
    // Volume leveling: a slow, gentle compressor plus make-up gain, switched in or out of
    // the one chain (never a second graph).
    this.leveler = this.ctx.createDynamicsCompressor();
    this.leveler.threshold.value = -24;
    this.leveler.knee.value = 18;
    this.leveler.ratio.value = 3;
    this.leveler.attack.value = 0.02;
    this.leveler.release.value = 0.4;
    this.makeup = this.ctx.createGain();
    this.makeup.gain.value = 1.6;
    this.leveler.connect(this.makeup);
  }

  /** Even out loudness between songs. */
  setNormalize(on: boolean) {
    if (on === this.leveling) return;
    this.leveling = on;
    this.rewire();
  }

  /** Catch peaks just under full scale, so boosted bands don't distort. */
  setLimiter(on: boolean) {
    if (on === this.limiting) return;
    this.limiting = on;
    if (on && !this.limiter) {
      const input = this.ctx.createDynamicsCompressor();
      input.threshold.value = LIMIT_DB;
      input.knee.value = 0;
      input.ratio.value = 20;
      input.attack.value = 0.002;
      input.release.value = 0.15;
      // The node adds its own make-up gain, (full-scale reduction)^0.6: take it back out.
      const output = this.ctx.createGain();
      output.gain.value = 10 ** ((LIMIT_DB * (1 - 1 / 20) * 0.6) / 20);
      input.connect(output);
      this.limiter = { input, output };
    }
    this.rewire();
  }

  /** Let each ear hear a little of the other channel, as speakers do (for headphones). */
  setCrossfeed(level: Crossfeed) {
    if (level === this.crossfeedLevel) return;
    this.crossfeedLevel = level;
    if (level !== 'off') {
      if (!this.crossfeed) this.crossfeed = this.buildCrossfeed();
      const amount = CROSSFEED[level];
      for (const node of this.crossfeed.give) node.gain.value = amount;
      for (const node of this.crossfeed.take) node.gain.value = -amount;
    }
    this.rewire();
  }

  private buildCrossfeed() {
    // Mono songs become two equal channels first; a splitter would leave the right one silent.
    this.toneOut.channelCount = 2;
    this.toneOut.channelCountMode = 'explicit';
    const input = this.ctx.createChannelSplitter(2);
    const output = this.ctx.createChannelMerger(2);
    const take: GainNode[] = [];
    const give: GainNode[] = [];
    // A gentle one-pole filter: the low part of each side moves partly to the other, as it
    // does around a head. What one side gains the other gives up, so anything in the centre
    // (voices, bass) keeps its level at every frequency.
    const kept = Math.exp((-2 * Math.PI * CROSSFEED_HZ) / this.ctx.sampleRate);
    for (const channel of [0, 1]) {
      const low = this.ctx.createIIRFilter([1 - kept], [1, -kept]);
      const taken = this.ctx.createGain();
      const given = this.ctx.createGain();
      input.connect(output, channel, channel);
      input.connect(low, channel);
      low.connect(taken).connect(output, 0, channel);
      low.connect(given).connect(output, 0, 1 - channel);
      take.push(taken);
      give.push(given);
    }
    return { input, output, take, give };
  }

  /** Parametric EQ and headphone correction, applied one after the other. */
  setCurves(curves: Curve[]) {
    const active = curves.filter((curve) => curve.on);
    this.preamp.gain.value = 10 ** (active.reduce((sum, curve) => sum + curve.preamp, 0) / 20);
    const wanted: Band[] = active.flatMap((curve) => curve.bands);
    if (wanted.length !== this.bands.length) {
      this.preamp.disconnect();
      for (const node of this.bands) node.disconnect();
      while (this.bands.length > wanted.length) this.bands.pop();
      while (this.bands.length < wanted.length) this.bands.push(this.ctx.createBiquadFilter());
      let tail: AudioNode = this.preamp;
      for (const node of this.bands) { tail.connect(node); tail = node; }
      tail.connect(this.toneOut);
    }
    wanted.forEach((band, index) => {
      const node = this.bands[index];
      node.type = band.type === 'peak' ? 'peaking' : band.type;
      node.frequency.value = Math.min(band.hz, this.ctx.sampleRate / 2);
      node.Q.value = band.q;
      node.gain.value = band.gain;
    });
  }

  /** Reconnects the optional stages between the tone controls and the analyser. */
  private rewire() {
    this.toneOut.disconnect();
    this.crossfeed?.output.disconnect();
    this.gain.disconnect();
    this.makeup.disconnect();
    this.limiter?.output.disconnect();
    if (this.crossfeed && this.crossfeedLevel !== 'off') {
      this.toneOut.connect(this.crossfeed.input);
      this.crossfeed.output.connect(this.gain);
    } else this.toneOut.connect(this.gain);
    let tail: AudioNode = this.gain;
    if (this.leveling) { tail.connect(this.leveler); tail = this.makeup; }
    if (this.limiting && this.limiter) { tail.connect(this.limiter.input); tail = this.limiter.output; }
    tail.connect(this.analyser);
  }

  /** Idempotent: the source is created exactly once per element. */
  attach(el: HTMLAudioElement) {
    if (this.lanes.has(el)) return;
    el.crossOrigin = 'anonymous';
    const source = this.ctx.createMediaElementSource(el);
    const lane = this.ctx.createGain();
    lane.gain.value = 1;
    source.connect(lane);
    lane.connect(this.filters[0]);
    this.lanes.set(el, { source, lane });
  }

  /** Fade one element's lane to `value` over `seconds` (0: at once). */
  setLane(el: HTMLMediaElement, value: number, seconds = 0) {
    const entry = this.lanes.get(el);
    if (!entry) return;
    const gain = entry.lane.gain;
    const now = this.ctx.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    if (seconds > 0) {
      // Equal-power-ish: a short curve sounds smoother than a straight line.
      const steps = 24;
      const from = gain.value;
      const curve = new Float32Array(steps).map((_, i) => {
        const t = i / (steps - 1);
        return value > from ? from + (value - from) * Math.sin((t * Math.PI) / 2) : from + (value - from) * (1 - Math.cos((t * Math.PI) / 2));
      });
      for (let i = 1; i < steps; i += 1) gain.linearRampToValueAtTime(curve[i], now + (seconds * i) / (steps - 1));
    } else {
      gain.setValueAtTime(value, now);
    }
  }

  /** EQ on/off keeps the band settings; off sets every band to 0 dB. */
  setEqEnabled(on: boolean) {
    this.eqOn = on;
    this.filters.forEach((filter, index) => { filter.gain.value = on ? this.gains[index] : 0; });
  }

  async resume() {
    if (this.ctx.state !== 'running') {
      await this.ctx.resume();
    }
  }

  setBandGain(index: number, db: number) {
    const filter = this.filters[index];
    if (!filter) return;
    this.gains[index] = db;
    if (this.eqOn) filter.gain.value = db;
  }

  /** Time-domain samples (waveform visualizer). */
  readWaveform(target: Uint8Array<ArrayBuffer>) {
    this.analyser.getByteTimeDomainData(target);
  }

  setVolume(value: number) {
    this.gain.gain.value = Math.min(1, Math.max(0, value));
  }

  readFrequency(target: Uint8Array<ArrayBuffer>) {
    this.analyser.getByteFrequencyData(target);
  }

  /** Peak deviation from silence, 0..1. Zero means the analyser is seeing nothing. */
  peak(): number {
    this.analyser.getByteTimeDomainData(this.timeData);
    let max = 0;
    for (let i = 0; i < this.timeData.length; i += 1) {
      const deviation = Math.abs(this.timeData[i] - 128);
      if (deviation > max) max = deviation;
    }
    return max / 128;
  }
}

let singleton: AudioEngine | null = null;

/** Audio hardware and the graph outlive any one component tree. */
export function getAudioEngine(): AudioEngine {
  if (!singleton) singleton = new AudioEngine();
  return singleton;
}
