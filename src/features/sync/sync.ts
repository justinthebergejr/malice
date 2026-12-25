import { getHistory, historyClearedAt, parseStored, replaceHistory, storeForm } from '../../core/history/history';
import { getSmart, parseSmart, replaceSmart, type SmartPlaylist } from '../../core/library/smart';
import { getSettings, updateSettings, type Settings } from '../../core/settings/settings';
import { mergePlays, mergeRegisters, parseDocument, stamp, type Registers, type SyncDocument } from '../../core/sync/document';
import { getPins, replacePins } from '../library/pins';

/**
 * Settings that make sense on every device. Left out: anything about this computer (shortcuts,
 * storage, headphones), its accounts, and switches that let something out or in (translation,
 * crash reports, the control API).
 */
const SHARED = [
  'displayName', 'colorScheme', 'customAccent', 'background', 'themes', 'theme', 'lyricsProviders', 'lyricsSize', 'wordHighlight',
  'normalize', 'crossfadeSec', 'gapless', 'autoplay', 'resume', 'smartCrossfade',
] as const satisfies readonly (keyof Settings)[];
/** The equalizer, unless this device keeps one per output. */
const SOUND = ['eqGains', 'eqPreset', 'eqOn', 'parametric', 'crossfeed', 'limiter'] as const satisfies readonly (keyof Settings)[];
const sharedKeys = (settings: Settings): readonly (keyof Settings)[] => (settings.soundPerDevice ? SHARED : [...SHARED, ...SOUND]);

const META = 'malice.sync.meta';
const removable = (key: string) => !key.startsWith('set:');

function meta(): Registers | null {
  try { return JSON.parse(localStorage.getItem(META) ?? 'null') as Registers | null; } catch { return null; }
}

function localValues(): Record<string, unknown> {
  const settings = getSettings();
  const values: Record<string, unknown> = {};
  for (const key of sharedKeys(settings)) values[`set:${key}`] = settings[key];
  getSmart().forEach((playlist, order) => { values[`smart:${playlist.id}`] = { ...playlist, order }; });
  getPins().forEach((id, order) => { if (/^[\w-]+$/u.test(id)) values[`pin:${id}`] = order; });
  return values;
}

const order = (value: unknown) => (typeof value === 'number' ? value : Number((value as { order?: unknown } | null)?.order) || 0);

function apply(registers: Registers): void {
  const settings = getSettings();
  const patch: Record<string, unknown> = {};
  for (const key of sharedKeys(settings)) {
    const register = registers[`set:${key}`];
    if (register && JSON.stringify(register.value) !== JSON.stringify(settings[key])) patch[key] = register.value;
  }
  // updateSettings checks every value, so a bad one becomes that setting's default.
  if (Object.keys(patch).length) updateSettings(patch as Partial<Settings>);
  const kept = (prefix: string) => Object.entries(registers).filter(([key, { value }]) => key.startsWith(prefix) && value !== null)
    .sort((a, b) => order(a[1].value) - order(b[1].value) || (a[0] < b[0] ? -1 : 1));
  replaceSmart(kept('smart:').map(([, { value }]) => parseSmart(value)).filter((entry): entry is SmartPlaylist => entry !== null));
  replacePins(kept('pin:').map(([key]) => key.slice(4)));
}

/** This device's document, brought up to date with what changed here. */
export function localDocument(first: boolean, now = Date.now()): SyncDocument {
  return { v: 1, registers: stamp(meta(), localValues(), removable, first, now), plays: getHistory(), clearedAt: historyClearedAt() };
}

/** Takes in the others' documents and returns the text this device should share. */
export function mergeDocuments(texts: string[], now = Date.now()): string {
  const others = texts.map((text) => parseDocument(text, parseStored)).filter((entry): entry is SyncDocument => entry !== null);
  const local = localDocument(others.length === 0, now);
  const all = [local, ...others];
  const registers = mergeRegisters(all.map((entry) => entry.registers));
  const clearedAt = Math.max(...all.map((entry) => entry.clearedAt));
  apply(registers);
  replaceHistory(mergePlays(all.map((entry) => entry.plays), clearedAt), clearedAt);
  // What was applied may differ from what arrived (checked, trimmed to a limit). Remember the
  // applied form under the same time, or this device would report a change it never made.
  const applied = localValues();
  const settled: Registers = Object.fromEntries(Object.entries(registers).map(([key, register]) => (
    [key, key in applied && register.value !== null ? { ...register, value: applied[key] } : register])));
  try { localStorage.setItem(META, JSON.stringify(settled)); } catch { /* stamped again next time */ }
  return JSON.stringify({ v: 1, registers: settled, plays: storeForm(getHistory()), clearedAt });
}

export function forgetSync(): void {
  try { localStorage.removeItem(META); } catch { /* nothing kept */ }
}
