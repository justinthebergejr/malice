import { expect, it } from 'vitest';
import { MIN_MAIN, mainWidth } from './useTightLayout';

it('works out the main page width the way the shell lays it out', () => {
  // 1400px, everything open: 1400 - 32 - 232 (nav) - 372 (player) = 764
  expect(mainWidth(1400, true, false)).toBe(764);
  // The narrow window from the report: an open player leaves the page far too little room.
  expect(mainWidth(660, false, false)).toBeLessThan(MIN_MAIN);
  // Both sides on their rails, the same window is fine.
  expect(mainWidth(660, false, true)).toBeGreaterThanOrEqual(MIN_MAIN - 30);
});
