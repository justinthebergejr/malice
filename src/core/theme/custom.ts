import { contrast } from './tokens';

/** A theme the listener made: an accent on a background color. */
export interface CustomTheme { name: string; accent: string; background: string; mode: 'dark' | 'light' }

const HEX = /^#[0-9a-f]{6}$/u;
const PREFIX = 'malice-theme';
export const MAX_THEMES = 30;

export function parseTheme(raw: unknown): CustomTheme | null {
  const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const hex = (color: unknown) => (typeof color === 'string' && HEX.test(color.toLowerCase()) ? color.toLowerCase() : null);
  const accent = hex(value.accent);
  const background = hex(value.background);
  const name = typeof value.name === 'string' ? value.name.replace(/[\u0000-\u001f\u007f]/gu, ' ').trim().slice(0, 40) : '';
  if (!accent || !background || !name) return null;
  return { name, accent, background, mode: value.mode === 'light' ? 'light' : 'dark' };
}

/** One line to paste to a friend: `malice-theme:dark:ff664d:1b1b1f:My%20theme`. */
export function themeCode(theme: CustomTheme): string {
  return [PREFIX, theme.mode, theme.accent.slice(1), theme.background.slice(1), encodeURIComponent(theme.name)].join(':');
}

export function themeFromCode(code: string): CustomTheme | null {
  const [prefix, mode, accent, background, name, ...rest] = code.trim().split(':');
  if (prefix !== PREFIX || rest.length || (mode !== 'dark' && mode !== 'light')) return null;
  try { return parseTheme({ mode, accent: `#${accent}`, background: `#${background}`, name: decodeURIComponent(name ?? '') }); } catch { return null; }
}

function mix(a: string, b: string, amount: number): string {
  const read = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  const to = read(b);
  return `#${read(a).map((c, i) => Math.round(c + (to[i] - c) * amount).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The shell's surface colors from one background color. The background is moved toward
 * black (dark) or white (light) until secondary text still reads on the lightest or
 * darkest surface made from it, whatever was picked.
 */
export function surfaceColors(background: string, light: boolean): Record<string, string> {
  const shades = (base: string) => (light ? {
    '--window': mix(base, '#000000', 0.06), '--bg': base, '--surface': mix(base, '#ffffff', 0.6),
    '--surface-2': mix(base, '#000000', 0.035), '--surface-hover': mix(base, '#000000', 0.075),
  } : {
    '--window': mix(base, '#000000', 0.26), '--bg': base, '--surface': mix(base, '#ffffff', 0.055),
    '--surface-2': mix(base, '#ffffff', 0.09), '--surface-hover': mix(base, '#ffffff', 0.13),
  });
  const muted = light ? '#615c68' : '#aaa5b0';
  let base = background;
  for (let step = 0; step < 24 && contrast(muted, shades(base)['--surface-hover']) < 4.5; step += 1) {
    base = mix(base, light ? '#ffffff' : '#000000', 0.15);
  }
  return shades(base);
}
