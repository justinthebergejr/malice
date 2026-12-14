import { describe, expect, it } from 'vitest';
import { contrast, customPalette } from './tokens';

it('picks readable text on a custom accent and lifts colors too dark for the window', () => {
  for (const hex of ['#ff664d', '#2ec4b6', '#f3eeeb', '#5b8cff', '#ffc145']) {
    const palette = customPalette(hex);
    expect(contrast(palette.accent, palette.onAccent)).toBeGreaterThanOrEqual(4.5);
  }
  const dark = customPalette('#101010');
  expect(contrast(dark.accent, '#1f1a19')).toBeGreaterThanOrEqual(3);
  expect(customPalette('not a color').accent).toBe('#ff664d');
});

describe('forLightTheme', () => {
  it('darkens pale accents until they read on light panels, keeping a near-white one as ink', async () => {
    const { forLightTheme, contrast, WHITE_PALETTE } = await import('./tokens');
    const mustard = forLightTheme({ accent: '#d8c54a', onAccent: '#171313', accentSoft: '#3a3534' });
    expect(contrast(mustard.accent, '#f7f6f9')).toBeGreaterThanOrEqual(3);
    expect(contrast(forLightTheme(WHITE_PALETTE).accent, '#f7f6f9')).toBeGreaterThanOrEqual(3);
    const dark = forLightTheme({ accent: '#2255aa', onAccent: '#ffffff', accentSoft: '#222233' });
    expect(dark.accent).toBe('#2255aa');
    expect(dark.onAccent).toBe('#ffffff');
  });
});
