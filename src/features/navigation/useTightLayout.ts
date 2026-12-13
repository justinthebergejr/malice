import { useEffect, useState } from 'react';

/** Narrower than this, the main page can't lay out its header and lists. */
export const MIN_MAIN = 520;

const clamp = (low: number, value: number, high: number) => Math.min(high, Math.max(low, value));

/**
 * Width the main page gets with the sidebar and player as the listener left them. Mirrors
 * the shell's CSS: `--nav-w`, `--player-w`, `--rail-w`, `--mini-w`, the gaps and padding.
 */
export function mainWidth(windowWidth: number, navExpanded: boolean, playerCollapsed: boolean): number {
  const nav = navExpanded ? clamp(184, windowWidth * 0.12 + 78, 232) : 64;
  const player = playerCollapsed ? 72 : clamp(272, windowWidth * 0.24 + 66, 372);
  return windowWidth - 4 * 8 - nav - player;
}

function isTight(navExpanded: boolean, playerCollapsed: boolean, compact: boolean): boolean {
  return typeof window !== 'undefined' && !compact && mainWidth(window.innerWidth, navExpanded, playerCollapsed) < MIN_MAIN;
}

/**
 * True when the window is too narrow for the main page beside an open sidebar and player.
 * Then both sides drop to their rails, and opening one lays it over the page instead of
 * squeezing it. (Phones use the compact layout instead.)
 */
export function useTightLayout(navExpanded: boolean, playerCollapsed: boolean, compact: boolean): boolean {
  const [tight, setTight] = useState(() => isTight(navExpanded, playerCollapsed, compact));
  useEffect(() => {
    const update = () => setTight(isTight(navExpanded, playerCollapsed, compact));
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [navExpanded, playerCollapsed, compact]);
  return tight;
}
