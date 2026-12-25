/** Parametric EQ: bands with their own frequency, gain and width, and AutoEq files. */
export type BandType = 'peak' | 'lowshelf' | 'highshelf';
export interface Band { type: BandType; hz: number; gain: number; q: number }
export interface Curve { on: boolean; preamp: number; bands: Band[] }
/** A headphone correction: a curve measured for one model. */
export interface HeadphoneCurve extends Curve { name: string }

export const MAX_BANDS = 10;
/** AutoEq profiles have up to ten filters; leave room for longer ones. */
export const MAX_HEADPHONE_BANDS = 20;
export const NO_CURVE: Curve = { on: false, preamp: 0, bands: [] };
export type Crossfeed = 'off' | 'low' | 'medium' | 'high';

const clamp = (value: unknown, low: number, high: number, fallback: number) => (
  typeof value === 'number' && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback);
const round = (value: number, step: number) => Math.round(value / step) * step;

export function parseBand(raw: unknown): Band | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.hz !== 'number' || !Number.isFinite(value.hz)) return null;
  return {
    type: value.type === 'lowshelf' || value.type === 'highshelf' ? value.type : 'peak',
    hz: Math.round(clamp(value.hz, 20, 20_000, 1000)),
    gain: Number(round(clamp(value.gain, -24, 24, 0), 0.1).toFixed(1)),
    q: Number(clamp(value.q, 0.1, 10, 1).toFixed(2)),
  };
}

export function parseCurve(raw: unknown, max = MAX_BANDS): Curve {
  const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const bands = Array.isArray(value.bands) ? value.bands.map(parseBand).filter((band): band is Band => band !== null) : [];
  return { on: value.on === true, preamp: Number(clamp(value.preamp, -30, 12, 0).toFixed(1)), bands: bands.slice(0, max) };
}

export function parseHeadphone(raw: unknown): HeadphoneCurve | null {
  const name = (raw as { name?: unknown } | null)?.name;
  if (typeof name !== 'string' || !name.trim()) return null;
  const curve = parseCurve(raw, MAX_HEADPHONE_BANDS);
  return curve.bands.length ? { ...curve, name: name.trim().slice(0, 80) } : null;
}

/**
 * An AutoEq / Equalizer APO "ParametricEQ.txt":
 *   Preamp: -6.2 dB
 *   Filter 1: ON PK Fc 105 Hz Gain 5.5 dB Q 0.70
 */
export function parseAutoEq(text: string, name: string): HeadphoneCurve | null {
  const preamp = /^\s*Preamp:\s*(-?[\d.]+)\s*dB/imu.exec(text);
  const bands: Band[] = [];
  const line = /^\s*Filter\s*\d*:\s*ON\s+(PK|PEQ|LSC?|HSC?|LSQ|HSQ)\s+Fc\s+([\d.]+)\s*Hz\s+Gain\s+(-?[\d.]+)\s*dB(?:\s+Q\s+([\d.]+))?/gimu;
  for (const [, kind, hz, gain, q] of text.matchAll(line)) {
    const type: BandType = /^LS/iu.test(kind) ? 'lowshelf' : /^HS/iu.test(kind) ? 'highshelf' : 'peak';
    const band = parseBand({ type, hz: Number(hz), gain: Number(gain), q: q ? Number(q) : 0.7 });
    if (band) bands.push(band);
  }
  const clean = name.replace(/\.[^.]+$/u, '').replace(/\s*ParametricEQ$/iu, '').trim();
  return bands.length ? parseHeadphone({ name: clean || 'Headphones', on: true, preamp: preamp ? Number(preamp[1]) : 0, bands }) : null;
}
