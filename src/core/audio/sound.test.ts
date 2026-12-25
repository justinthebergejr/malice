import { describe, expect, it } from 'vitest';
import { MAX_BANDS, parseAutoEq, parseCurve } from './parametric';
import { fadeInBars, shapeOf } from './shape';

describe('parametric curves', () => {
  it('reads an AutoEq file and skips filters that are off', () => {
    const text = 'Preamp: -6.2 dB\r\nFilter 1: ON LSC Fc 105 Hz Gain 5.5 dB Q 0.70\r\nFilter 2: ON PK Fc 2001.4 Hz Gain -3.1 dB Q 1.41\r\nFilter 3: OFF PK Fc 50 Hz Gain 9 dB Q 1\r\nFilter 4: ON HSC Fc 10000 Hz Gain 2.0 dB Q 0.70';
    expect(parseAutoEq(text, 'Sennheiser HD 600 ParametricEQ.txt')).toEqual({
      name: 'Sennheiser HD 600', on: true, preamp: -6.2,
      bands: [{ type: 'lowshelf', hz: 105, gain: 5.5, q: 0.7 }, { type: 'peak', hz: 2001, gain: -3.1, q: 1.41 }, { type: 'highshelf', hz: 10000, gain: 2, q: 0.7 }],
    });
    expect(parseAutoEq('GraphicEQ: 20 0.0; 21 0.0', 'x.txt')).toBeNull();
  });
  it('keeps saved values in range', () => {
    const curve = parseCurve({ on: true, preamp: 99, bands: [...Array(30)].map(() => ({ hz: 5, gain: -99, q: 0 })) });
    expect(curve.preamp).toBe(12);
    expect(curve.bands).toHaveLength(MAX_BANDS);
    expect(curve.bands[0]).toEqual({ type: 'peak', hz: 20, gain: -24, q: 0.1 });
    expect(parseCurve(null)).toEqual({ on: false, preamp: 0, bands: [] });
  });
});

describe('song shape', () => {
  const rate = 11_025;
  const song = (bpm: number) => {
    const samples = new Float32Array(rate * 40);
    for (let i = rate * 2; i < rate * 35; i += 1) {
      const beat = ((i / rate - 2) * bpm) / 60 % 1;
      samples[i] = Math.sin(i * 0.3) * (0.05 + 0.8 * Math.exp(-beat * 12));
    }
    return samples;
  };
  it('finds the silence at both ends and the tempo', () => {
    for (const bpm of [90, 128]) {
      const shape = shapeOf(song(bpm), rate);
      expect(shape.lead).toBeCloseTo(2, 1);
      expect(shape.end).toBeCloseTo(35, 0);
      expect(Math.abs(shape.bpm! - bpm)).toBeLessThan(2.5);
    }
    expect(shapeOf(new Float32Array(rate * 12), rate)).toEqual({ lead: 0, end: 12, bpm: null });
  });
  it('rounds a fade to whole bars', () => {
    expect(fadeInBars(6, 120)).toBe(6);
    expect(fadeInBars(5, 120)).toBe(6);
    expect(fadeInBars(2, 60)).toBe(4);
    expect(fadeInBars(5, null)).toBe(5);
  });
});
