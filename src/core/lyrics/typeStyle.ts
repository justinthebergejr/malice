/**
 * The look of the typography edit, chosen by the listener: background, text and highlight
 * colours and a font. Saved for one song, one album, or everywhere, in local storage. A song's
 * own choice wins over its album's, which wins over the everywhere one. Colours here only ever
 * style the typography view; they never touch the app's accent.
 */

export type TypeBackground = 'auto' | 'solid' | 'gradient';
export type TypeFont = 'default' | 'serif' | 'rounded' | 'mono' | 'condensed';
export type TypeScope = 'song' | 'album' | 'global';

export interface TypeStyle {
  /** Auto follows the song's ambient colours; solid and gradient use `bg1` (and `bg2`). */
  background: TypeBackground;
  bg1: string;
  bg2: string;
  /** Empty means the default (white text, the app's accent for highlights). */
  text: string;
  highlight: string;
  font: TypeFont;
}

export const DEFAULT_TYPE_STYLE: TypeStyle = {
  background: 'auto', bg1: '#1b1620', bg2: '#4a2230', text: '', highlight: '', font: 'default',
};

export const TYPE_FONTS: Record<TypeFont, { label: string; family: string | null; weight: number }> = {
  default: { label: 'Default', family: null, weight: 900 },
  serif: { label: 'Serif', family: "Georgia, 'Times New Roman', serif", weight: 700 },
  rounded: { label: 'Rounded', family: "'Nunito', 'Arial Rounded MT Bold', 'SF Pro Rounded', 'Segoe UI', system-ui, sans-serif", weight: 800 },
  mono: { label: 'Mono', family: "'Cascadia Code', 'SF Mono', Menlo, Consolas, monospace", weight: 700 },
  condensed: { label: 'Condensed', family: "'Bahnschrift Condensed', 'Arial Narrow', 'Roboto Condensed', 'Helvetica Neue', sans-serif", weight: 700 },
};

interface Store { global: TypeStyle | null; songs: Record<string, TypeStyle>; albums: Record<string, TypeStyle> }

const KEY = 'malice.typeStyles';
const HEX = /^#[0-9a-f]{6}$/u;
/** Enough for a big library without letting local storage grow without bound. */
const MAX_SAVED = 500;

const hex = (value: unknown, fallback: string) =>
  typeof value === 'string' && HEX.test(value.toLowerCase()) ? value.toLowerCase() : fallback;

/** A stored style, cleaned: anything unknown or malformed falls back to the default. */
export function parseTypeStyle(raw: unknown): TypeStyle {
  const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const pick = <T extends string>(candidate: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(candidate as T) ? candidate as T : fallback;
  return {
    background: pick(value.background, ['auto', 'solid', 'gradient'] as const, DEFAULT_TYPE_STYLE.background),
    bg1: hex(value.bg1, DEFAULT_TYPE_STYLE.bg1),
    bg2: hex(value.bg2, DEFAULT_TYPE_STYLE.bg2),
    text: value.text === '' ? '' : hex(value.text, ''),
    highlight: value.highlight === '' ? '' : hex(value.highlight, ''),
    font: pick(value.font, Object.keys(TYPE_FONTS) as TypeFont[], DEFAULT_TYPE_STYLE.font),
  };
}

function parseMap(raw: unknown): Record<string, TypeStyle> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, TypeStyle> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>).slice(-MAX_SAVED)) {
    if (key && key.length <= 200) out[key] = parseTypeStyle(value);
  }
  return out;
}

function load(): Store {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, unknown> | null;
    return {
      global: raw?.global ? parseTypeStyle(raw.global) : null,
      songs: parseMap(raw?.songs),
      albums: parseMap(raw?.albums),
    };
  } catch {
    return { global: null, songs: {}, albums: {} };
  }
}

let store: Store | null = null;
const listeners = new Set<() => void>();
const current = () => (store ??= load());

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(current())); } catch { /* preference only */ }
  for (const listener of listeners) listener();
}

export function subscribeTypeStyles(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** The style for a song, and where it comes from (`null` scope: nothing saved, the default). */
export function typeStyleFor(song: string | null, album: string | null): { style: TypeStyle; scope: TypeScope | null } {
  const saved = current();
  if (song && saved.songs[song]) return { style: saved.songs[song], scope: 'song' };
  if (album && saved.albums[album]) return { style: saved.albums[album], scope: 'album' };
  if (saved.global) return { style: saved.global, scope: 'global' };
  return { style: DEFAULT_TYPE_STYLE, scope: null };
}

/** The style saved at exactly this scope, if any (no falling back). */
export function typeStyleAt(scope: TypeScope, key: string | null): TypeStyle | null {
  const saved = current();
  if (scope === 'global') return saved.global;
  if (!key) return null;
  return (scope === 'song' ? saved.songs : saved.albums)[key] ?? null;
}

export function saveTypeStyle(scope: TypeScope, key: string | null, style: TypeStyle): void {
  const saved = current();
  const clean = parseTypeStyle(style);
  if (scope === 'global') saved.global = clean;
  else if (key) {
    const map = scope === 'song' ? saved.songs : saved.albums;
    delete map[key];
    map[key] = clean;
    const keys = Object.keys(map);
    for (const old of keys.slice(0, Math.max(0, keys.length - MAX_SAVED))) delete map[old];
  } else return;
  save();
}

export function clearTypeStyle(scope: TypeScope, key: string | null): void {
  const saved = current();
  if (scope === 'global') saved.global = null;
  else if (key) delete (scope === 'song' ? saved.songs : saved.albums)[key];
  save();
}

/** Forget the in-memory copy (tests). */
export function resetTypeStylesForTests(): void { store = null; }
