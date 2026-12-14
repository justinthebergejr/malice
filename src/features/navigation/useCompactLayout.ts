import { useSyncExternalStore } from 'react';

/**
 * Phones and tablets get the mobile layout (tabs at the bottom, player as a sheet), whatever
 * the window's shape: a touch screen with no hover, or a mobile browser. A narrow desktop
 * window keeps the desktop layout.
 */
export const COMPACT_QUERY = '(hover: none) and (pointer: coarse)';

function query(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(COMPACT_QUERY) : null;
}

/** A mobile browser by its own report (Chromium's client hint), or by its user agent. */
export function mobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const hints = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (typeof hints?.mobile === 'boolean' && hints.mobile) return true;
  // iPadOS reports a Mac user agent; a Mac never has more than one touch point.
  const touchMac = /Macintosh/u.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
  return touchMac || /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle/u.test(navigator.userAgent);
}

function subscribe(listener: () => void) {
  const list = query();
  list?.addEventListener('change', listener);
  return () => list?.removeEventListener('change', listener);
}

export function useCompactLayout(): boolean {
  return useSyncExternalStore(subscribe, () => mobileDevice() || (query()?.matches ?? false), () => false);
}
