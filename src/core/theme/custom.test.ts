import { expect, it } from 'vitest';
import { surfaceColors, themeCode, themeFromCode } from './custom';
import { contrast } from './tokens';

it('shares a theme as one line and refuses anything else', () => {
  const theme = { name: 'Night: blue', accent: '#4d8dff', background: '#10141f', mode: 'dark' as const };
  expect(themeFromCode(` ${themeCode(theme)} `)).toEqual(theme);
  for (const bad of ['', 'malice-theme:dark:zzz:10141f:x', 'malice-theme:dark:4d8dff:10141f:', 'malice-theme:dark:4d8dff:10141f:%', 'malice-theme:dark:4d8dff:10141f:x:url(evil)']) {
    expect(themeFromCode(bad)).toBeNull();
  }
});

it('keeps text readable on any background', () => {
  for (const background of ['#ffffff', '#000000', '#ff0000', '#00ff88', '#1b1b1f']) {
    for (const color of Object.values(surfaceColors(background, false))) expect(contrast('#aaa5b0', color)).toBeGreaterThan(4.49);
    for (const color of Object.values(surfaceColors(background, true))) expect(contrast('#615c68', color)).toBeGreaterThan(4.49);
  }
  expect(surfaceColors('#1b1b1f', false)['--bg']).toBe('#1b1b1f');
});
