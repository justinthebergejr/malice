/**
 * App preferences: one small, validated document in local storage. No secrets live here
 * (the YouTube session and the Musixmatch token are kept by Rust in the OS credential
 * store). Unknown or malformed values fall back to defaults instead of breaking startup.
 */

import { MAX_THEMES, parseTheme, type CustomTheme } from '../theme/custom';
import { LYRIC_LANGUAGES } from '../platform/translate';
import { NO_CURVE, parseCurve, parseHeadphone, type Crossfeed, type Curve, type HeadphoneCurve } from '../audio/parametric';
import { PRELOAD_COUNTS, PRELOAD_LIMITS_MB } from '../player/preload';
import { parseShortcuts, type ShortcutKeys } from '../platform/shortcuts';

export type ColorScheme = 'default' | 'custom' | 'artwork';
export type MotionSetting = 'system' | 'reduce';
export type ThemeMode = 'dark' | 'light' | 'system';
export const CROSSFADES = [0, 2, 4, 6, 8, 10, 12] as const;
export const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Bass boost': [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  'Treble boost': [0, 0, 0, 0, 0, 1, 2, 4, 5, 6],
  Vocal: [-2, -2, -1, 1, 3, 4, 3, 1, 0, -1],
  Rock: [4, 3, 2, 0, -1, -1, 1, 2, 3, 4],
  Electronic: [5, 4, 1, 0, -2, 1, 0, 1, 4, 5],
  Acoustic: [3, 2, 1, 1, 2, 2, 3, 3, 2, 1],
  Loudness: [5, 3, 0, 0, -2, 0, -1, 0, 3, 5],
};
export const EQ_LIMIT_DB = 12;

/** Lyric sources Rust knows, in the default order. */
export const LYRICS_PROVIDERS = ['Spicy Lyrics', 'BiniLyrics', 'Musixmatch', 'Unison', 'LRCLIB', 'BetterLyrics', 'SimpMusic'] as const;
export type LyricsProvider = (typeof LYRICS_PROVIDERS)[number];
export interface ProviderSetting { name: LyricsProvider; on: boolean }

export const SPEEDS = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const;
export const UI_SCALES = [0.9, 1, 1.1, 1.25] as const;
export type LyricsSize = 'small' | 'medium' | 'large';
export const CACHE_SIZES_MB = [512, 1024, 2048, 4096, 8192] as const;

export interface Settings {
  /** First-run setup finished (or skipped). */
  setupDone: boolean;
  /** What the greeting calls you; empty uses the signed-in account's first name. */
  displayName: string;
  colorScheme: ColorScheme;
  /** `#rrggbb`, used when `colorScheme` is `custom`. */
  customAccent: string;
  /** `#rrggbb` the app's surfaces are made from; null keeps the default ones. */
  background: string | null;
  themes: CustomTheme[];
  motion: MotionSetting;
  playbackRate: number;
  cacheMb: number;
  lyricsProviders: ProviderSetting[];
  lyricsSize: LyricsSize;
  /** Fill each word as it is sung, when the lyrics have word timing. */
  wordHighlight: boolean;
  /** Language code for a translation under each line, or `off`. */
  lyricsTranslate: string;
  /** Latin letters under lines written in another script. */
  lyricsRomanize: boolean;
  /** Even out loudness between songs (a gentle compressor in the audio graph). */
  normalize: boolean;
  uiScale: number;
  /** Dark, light, or follow the system. */
  theme: ThemeMode;
  /** Seconds of overlap between songs; 0 is off. */
  crossfadeSec: number;
  /** With crossfade off, start the next song the moment this one ends (preloaded). */
  gapless: boolean;
  /** When the queue runs out, keep going with similar songs (YouTube Music radio). */
  autoplay: boolean;
  /** Open with the last queue and position, paused. */
  resume: boolean;
  /** Songs fetched ahead of the current one, and the daily limit in MB (0: none). */
  preloadCount: number;
  preloadLimitMb: number;
  /** Key combinations that work from any app. */
  shortcuts: ShortcutKeys;
  /** Ten band gains in dB (EQ_BANDS order) and the preset they came from, if any. */
  eqGains: number[];
  eqPreset: string | null;
  eqOn: boolean;
  /** The listener's own parametric bands, and a correction for their headphones. */
  parametric: Curve;
  headphone: HeadphoneCurve | null;
  crossfeed: Crossfeed;
  limiter: boolean;
  /** Remember the equalizer separately for each output device. */
  soundPerDevice: boolean;
  /** Fit crossfades to each song: skip silence and last whole bars. */
  smartCrossfade: boolean;
  /** Startup, loading, memory and buffer figures over the app. */
  performanceOverlay: boolean;
  /** Keep errors on this device to review and report. */
  crashReports: boolean;
  /** Look for a new version at start and twice a day. */
  checkUpdates: boolean;
  /** Let other programs on this computer control playback. */
  controlApi: boolean;
  /** Share the current song through Discord Rich Presence. */
  discordRpc: boolean;
  /** Last.fm scrobbles and "now playing" (keys and session are in the credential store). */
  lastfm: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  setupDone: false,
  displayName: '',
  colorScheme: 'default',
  customAccent: '#b46cff',
  background: null,
  themes: [],
  motion: 'system',
  playbackRate: 1,
  cacheMb: 2048,
  lyricsProviders: LYRICS_PROVIDERS.map((name) => ({ name, on: true })),
  lyricsSize: 'medium',
  wordHighlight: true,
  lyricsTranslate: 'off',
  lyricsRomanize: false,
  normalize: false,
  uiScale: 1,
  theme: 'dark',
  crossfadeSec: 0,
  gapless: true,
  autoplay: true,
  resume: true,
  preloadCount: 2,
  preloadLimitMb: 500,
  shortcuts: {},
  eqGains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  eqPreset: 'Flat',
  eqOn: true,
  parametric: NO_CURVE,
  headphone: null,
  crossfeed: 'off',
  limiter: false,
  soundPerDevice: false,
  smartCrossfade: false,
  performanceOverlay: false,
  crashReports: false,
  checkUpdates: true,
  controlApi: false,
  discordRpc: false,
  lastfm: false,
};

const KEY = 'malice.settings';
const HEX = /^#[0-9a-f]{6}$/u;

export function parseSettings(raw: unknown): Settings {
  const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const pick = <T>(candidate: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(candidate as T) ? candidate as T : fallback;
  return {
    setupDone: value.setupDone === true,
    displayName: cleanName(value.displayName),
    colorScheme: pick(value.colorScheme, ['default', 'custom', 'artwork'] as const, DEFAULT_SETTINGS.colorScheme),
    customAccent: typeof value.customAccent === 'string' && HEX.test(value.customAccent.toLowerCase())
      ? value.customAccent.toLowerCase() : DEFAULT_SETTINGS.customAccent,
    background: typeof value.background === 'string' && HEX.test(value.background.toLowerCase()) ? value.background.toLowerCase() : null,
    themes: Array.isArray(value.themes) ? value.themes.map(parseTheme).filter((theme): theme is CustomTheme => theme !== null).slice(0, MAX_THEMES) : [],
    motion: pick(value.motion, ['system', 'reduce'] as const, DEFAULT_SETTINGS.motion),
    playbackRate: pick(value.playbackRate, SPEEDS, DEFAULT_SETTINGS.playbackRate),
    cacheMb: pick(value.cacheMb, CACHE_SIZES_MB, DEFAULT_SETTINGS.cacheMb),
    lyricsProviders: parseProviders(value.lyricsProviders),
    lyricsSize: pick(value.lyricsSize, ['small', 'medium', 'large'] as const, DEFAULT_SETTINGS.lyricsSize),
    wordHighlight: value.wordHighlight !== false,
    lyricsTranslate: LYRIC_LANGUAGES.some(([code]) => code === value.lyricsTranslate) ? value.lyricsTranslate as string : 'off',
    lyricsRomanize: value.lyricsRomanize === true,
    normalize: value.normalize === true,
    uiScale: pick(value.uiScale, UI_SCALES, DEFAULT_SETTINGS.uiScale),
    theme: pick(value.theme, ['dark', 'light', 'system'] as const, DEFAULT_SETTINGS.theme),
    crossfadeSec: pick(value.crossfadeSec, CROSSFADES, DEFAULT_SETTINGS.crossfadeSec),
    gapless: value.gapless !== false,
    autoplay: value.autoplay !== false,
    resume: value.resume !== false,
    preloadCount: pick(value.preloadCount, PRELOAD_COUNTS, DEFAULT_SETTINGS.preloadCount as (typeof PRELOAD_COUNTS)[number]),
    preloadLimitMb: pick(value.preloadLimitMb, PRELOAD_LIMITS_MB, DEFAULT_SETTINGS.preloadLimitMb as (typeof PRELOAD_LIMITS_MB)[number]),
    shortcuts: parseShortcuts(value.shortcuts),
    eqGains: Array.isArray(value.eqGains) && value.eqGains.length === 10
      && value.eqGains.every((g) => typeof g === 'number' && Number.isFinite(g))
      ? (value.eqGains as number[]).map((g) => Math.max(-EQ_LIMIT_DB, Math.min(EQ_LIMIT_DB, Math.round(g * 2) / 2)))
      : DEFAULT_SETTINGS.eqGains,
    eqPreset: typeof value.eqPreset === 'string' && value.eqPreset in EQ_PRESETS ? value.eqPreset
      : value.eqPreset === null ? null : DEFAULT_SETTINGS.eqPreset,
    eqOn: value.eqOn !== false,
    parametric: parseCurve(value.parametric),
    headphone: parseHeadphone(value.headphone),
    crossfeed: pick(value.crossfeed, ['off', 'low', 'medium', 'high'] as const, DEFAULT_SETTINGS.crossfeed),
    limiter: value.limiter === true,
    soundPerDevice: value.soundPerDevice === true,
    smartCrossfade: value.smartCrossfade === true,
    performanceOverlay: value.performanceOverlay === true,
    crashReports: value.crashReports === true,
    checkUpdates: value.checkUpdates !== false,
    controlApi: value.controlApi === true,
    discordRpc: value.discordRpc === true,
    lastfm: value.lastfm === true,
  };
}

export const NAME_MAX = 40;

/** A short, single-line name with no control characters. */
export function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, NAME_MAX);
}

/** The saved order, then any source added since (switched on), each name once. */
function parseProviders(raw: unknown): ProviderSetting[] {
  const out: ProviderSetting[] = [];
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (!entry || typeof entry !== 'object') continue;
      const { name, on } = entry as Record<string, unknown>;
      if (!LYRICS_PROVIDERS.includes(name as LyricsProvider) || out.some((p) => p.name === name)) continue;
      out.push({ name: name as LyricsProvider, on: on !== false });
    }
  }
  for (const name of LYRICS_PROVIDERS) if (!out.some((p) => p.name === name)) out.push({ name, on: true });
  return out;
}

function read(): Settings {
  try {
    const text = localStorage.getItem(KEY);
    return parseSettings(text ? JSON.parse(text) : null);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

let current: Settings | null = null;
const listeners = new Set<() => void>();

export function getSettings(): Settings {
  current ??= read();
  return current;
}

export function updateSettings(patch: Partial<Settings>): void {
  current = parseSettings({ ...getSettings(), ...patch });
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* preference only */ }
  for (const listener of listeners) listener();
}

export function subscribeSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Tests only. */
export function resetSettingsForTests(): void {
  current = null;
}

// ---- Per-song lyric timing ------------------------------------------------------------
// Music videos and some releases start earlier or later than the synced lyrics. The fix
// belongs to the song, so it is remembered per track ID.

const OFFSETS_KEY = 'malice.lyrics.offsets';
const MAX_OFFSETS = 500;
export const OFFSET_STEP_MS = 250;
export const MAX_OFFSET_MS = 30_000;

function readOffsets(): Record<string, number> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(OFFSETS_KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [id, ms] of Object.entries(parsed as Record<string, unknown>)) {
      if (id.length <= 200 && typeof ms === 'number' && Number.isFinite(ms) && ms !== 0) {
        out[id] = clampOffset(ms);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function clampOffset(ms: number): number {
  return Math.max(-MAX_OFFSET_MS, Math.min(MAX_OFFSET_MS, Math.round(ms / 50) * 50));
}

let offsets: Record<string, number> | null = null;
const offsetListeners = new Set<() => void>();

export function lyricsOffset(trackId: string | null): number {
  if (!trackId) return 0;
  offsets ??= readOffsets();
  return offsets[trackId] ?? 0;
}

export function setLyricsOffset(trackId: string, ms: number): void {
  offsets ??= readOffsets();
  const next = { ...offsets };
  const value = clampOffset(ms);
  delete next[trackId];
  if (value !== 0) next[trackId] = value;
  // Keep the newest entries when the list grows long.
  const ids = Object.keys(next);
  for (const id of ids.slice(0, Math.max(0, ids.length - MAX_OFFSETS))) delete next[id];
  offsets = next;
  try { localStorage.setItem(OFFSETS_KEY, JSON.stringify(next)); } catch { /* preference only */ }
  for (const listener of offsetListeners) listener();
}

export function subscribeOffsets(listener: () => void): () => void {
  offsetListeners.add(listener);
  return () => { offsetListeners.delete(listener); };
}

export function resetOffsetsForTests(): void {
  offsets = null;
}
