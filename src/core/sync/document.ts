import type { Play } from '../history/history';

/**
 * What sync carries, and how two devices' copies become one. Each value (a setting, a smart
 * playlist, a pinned playlist) is a register with the time it last changed; the newest wins.
 * Plays are only ever added, so both sides' plays are kept.
 */
export interface Register { value: unknown; at: number }
export type Registers = Record<string, Register>;
export interface SyncDocument { v: 1; registers: Registers; plays: Play[]; clearedAt: number }

const MAX_REGISTERS = 2000;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Stamps what changed here since the last sync. `removable` keys that are gone become
 * removals; other missing keys (a setting this device doesn't share just now) stay as they were.
 * A device with nothing saved yet stamps its values as the oldest, so joining never
 * overwrites what the others have.
 */
export function stamp(before: Registers | null, values: Record<string, unknown>, removable: (key: string) => boolean, first: boolean, now: number): Registers {
  if (!before) return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value, at: first ? 1 : 0 }]));
  const next: Registers = { ...before };
  for (const [key, value] of Object.entries(values)) {
    const known = before[key];
    // Later than anything seen for it, even if another device's clock runs ahead.
    if (!known || !same(known.value, value)) next[key] = { value, at: known ? Math.max(now, known.at + 1) : now };
  }
  for (const [key, known] of Object.entries(before)) {
    if (removable(key) && !(key in values) && known.value !== null) next[key] = { value: null, at: Math.max(now, known.at + 1) };
  }
  return next;
}

/** The newest of each. Equal times are settled the same way on every device. */
export function mergeRegisters(all: Registers[]): Registers {
  const out: Registers = {};
  for (const registers of all) {
    for (const [key, register] of Object.entries(registers)) {
      const known = out[key];
      if (!known || register.at > known.at || (register.at === known.at && JSON.stringify(register.value) > JSON.stringify(known.value))) out[key] = register;
    }
  }
  return out;
}

const minute = (at: number) => Math.floor(at / 60_000);

export function mergePlays(all: Play[][], clearedAt: number): Play[] {
  const out = new Map<string, Play>();
  for (const plays of all) {
    for (const play of plays) {
      if (play.at < clearedAt) continue;
      const key = `${play.item.id}|${minute(play.at)}`;
      const known = out.get(key);
      if (!known || play.seconds > known.seconds) out.set(key, play);
    }
  }
  return [...out.values()].sort((a, b) => a.at - b.at || (a.item.id < b.item.id ? -1 : 1));
}

/** Another device's document, checked. `parsePlays` applies the history's own rules. */
export function parseDocument(text: string, parsePlays: (raw: unknown) => Play[]): SyncDocument | null {
  try {
    const raw = JSON.parse(text) as Partial<Record<keyof SyncDocument, unknown>> | null;
    if (!raw || raw.v !== 1 || !raw.registers || typeof raw.registers !== 'object') return null;
    const registers: Registers = {};
    for (const [key, register] of Object.entries(raw.registers as Record<string, Partial<Register> | null>).slice(0, MAX_REGISTERS)) {
      if (/^(?:set|smart|pin):[\w-]{1,200}$/u.test(key) && register && typeof register.at === 'number' && Number.isFinite(register.at) && register.at >= 0) {
        registers[key] = { value: register.value ?? null, at: register.at };
      }
    }
    return { v: 1, registers, plays: parsePlays(raw.plays), clearedAt: typeof raw.clearedAt === 'number' && Number.isFinite(raw.clearedAt) ? raw.clearedAt : 0 };
  } catch { return null; }
}
