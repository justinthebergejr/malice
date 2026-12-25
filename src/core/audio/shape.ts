/** What a song's audio looks like at its edges, for crossfades that fit it. */
export interface TrackShape {
  /** Seconds of silence before the first sound. */
  lead: number;
  /** When the last sound ends, in seconds. */
  end: number;
  /** Beats per minute, or null when there is no clear beat. */
  bpm: number | null;
}

/** Low enough to keep a whole song small in memory, high enough for silence and beats. */
export const ANALYSIS_RATE = 11_025;
const MAX_BYTES = 40 * 1024 * 1024;
const SILENCE = 10 ** (-50 / 20);

export function shapeOf(samples: Float32Array, rate: number): TrackShape {
  const duration = samples.length / rate;
  const frame = Math.max(1, Math.round(rate * 0.05));
  const frames = Math.floor(samples.length / frame);
  const loud = (at: number) => {
    let sum = 0;
    for (let i = at * frame; i < (at + 1) * frame; i += 1) sum += samples[i] * samples[i];
    return Math.sqrt(sum / frame) > SILENCE;
  };
  let first = 0;
  while (first < frames && !loud(first)) first += 1;
  if (first === frames) return { lead: 0, end: duration, bpm: null };
  let last = frames - 1;
  while (last > first && !loud(last)) last -= 1;
  return { lead: (first * frame) / rate, end: Math.min(duration, ((last + 1) * frame) / rate), bpm: tempo(samples, rate) };
}

/** Autocorrelation of how sharply loudness rises, over the middle minute of the song. */
function tempo(samples: Float32Array, rate: number): number | null {
  const hop = Math.round(rate / 100);
  const length = Math.min(samples.length, rate * 60);
  if (length < rate * 10) return null;
  const start = Math.floor((samples.length - length) / 2);
  const count = Math.floor(length / hop);
  const rise = new Float32Array(count);
  let previous = 0;
  let mean = 0;
  for (let at = 0; at < count; at += 1) {
    let sum = 0;
    for (let i = start + at * hop; i < start + (at + 1) * hop; i += 1) sum += samples[i] * samples[i];
    const level = Math.log1p(1000 * Math.sqrt(sum / hop));
    rise[at] = at ? Math.max(0, level - previous) : 0;
    previous = level;
    mean += rise[at] / count;
  }
  const perSecond = rate / hop;
  let energy = 0;
  for (let at = 0; at < count; at += 1) { rise[at] -= mean; energy += rise[at] * rise[at]; }
  if (energy <= 0) return null;
  let best = { score: 0, lag: 0, match: 0 };
  for (let lag = Math.floor((perSecond * 60) / 180); lag <= Math.ceil((perSecond * 60) / 65); lag += 1) {
    let sum = 0;
    for (let at = lag; at < count; at += 1) sum += rise[at] * rise[at - lag];
    const match = sum / energy;
    // Half and double tempo match almost as well: prefer the one nearest 120.
    const octaves = Math.log2((60 * perSecond) / lag / 120);
    const score = match * Math.exp(-0.5 * (octaves / 0.7) ** 2);
    if (score > best.score) best = { score, lag, match };
  }
  return best.match > 0.15 ? (60 * perSecond) / best.lag : null;
}

/** The crossfade nearest `seconds` that lasts a whole number of bars (four beats). */
export function fadeInBars(seconds: number, bpm: number | null): number {
  if (!bpm) return seconds;
  const bar = 240 / bpm;
  return Math.min(12, Math.max(1, Math.round(seconds / bar)) * bar);
}

/** Reads a song from the local media server; null when this system can't decode it. */
export async function analyzeSource(url: string): Promise<TrackShape | null> {
  if (typeof OfflineAudioContext === 'undefined') return null;
  try {
    const response = await fetch(url);
    if (!response.ok || Number(response.headers.get('content-length') ?? 0) > MAX_BYTES) return null;
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > MAX_BYTES) return null;
    const audio = await new OfflineAudioContext(1, 1, ANALYSIS_RATE).decodeAudioData(bytes);
    const mono = audio.getChannelData(0).slice();
    if (audio.numberOfChannels > 1) {
      const right = audio.getChannelData(1);
      for (let i = 0; i < mono.length; i += 1) mono[i] = (mono[i] + right[i]) / 2;
    }
    return shapeOf(mono, audio.sampleRate);
  } catch { return null; }
}
