import type { UnlistenFn } from '@tauri-apps/api/event';
import { invoke, listen } from './bridge';

export const SHORTCUT_ACTIONS = ['play-pause', 'previous', 'next', 'volume-up', 'volume-down'] as const;
export type ShortcutAction = (typeof SHORTCUT_ACTIONS)[number];
export type ShortcutKeys = Partial<Record<ShortcutAction, string>>;

/** Registers these keys system-wide, replacing any before. Resolves with the refused actions. */
export function setShortcuts(keys: ShortcutKeys): Promise<ShortcutAction[]> {
  return invoke<ShortcutAction[]>('shortcuts_set', { keys });
}

export function onShortcut(handler: (action: ShortcutAction) => void): Promise<UnlistenFn> {
  return listen<ShortcutAction>('shortcut://pressed', (event) => {
    if (SHORTCUT_ACTIONS.includes(event.payload)) handler(event.payload);
  });
}

const KEY = /^(?:Key[A-Z]|Digit\d|F(?:[1-9]|1\d|2[0-4])|Arrow(?:Up|Down|Left|Right)|Space|Home|End|PageUp|PageDown|Insert|Delete|Minus|Equal|Comma|Period|Slash|Backslash|Semicolon|Quote|Bracket(?:Left|Right)|Backquote)$/u;
const MODIFIERS = ['Control', 'Alt', 'Shift', 'Super'];

/** The combination held in a key press, or null until it has a modifier and a usable key. */
export function keysFromEvent(event: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>): string | null {
  if (!KEY.test(event.code) || !(event.ctrlKey || event.altKey || event.metaKey)) return null;
  const held = [event.ctrlKey, event.altKey, event.shiftKey, event.metaKey];
  return [...MODIFIERS.filter((_, at) => held[at]), event.code].join('+');
}

export function parseShortcuts(raw: unknown): ShortcutKeys {
  const out: ShortcutKeys = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const action of SHORTCUT_ACTIONS) {
    const keys = (raw as Record<string, unknown>)[action];
    if (typeof keys !== 'string') continue;
    const parts = keys.split('+');
    const key = parts.pop() ?? '';
    if (KEY.test(key) && parts.some((part) => part !== 'Shift') && parts.every((part) => MODIFIERS.includes(part))) out[action] = keys;
  }
  return out;
}

export function keysLabel(keys: string, mac: boolean): string {
  const names: Record<string, string> = mac
    ? { Control: '⌃', Alt: '⌥', Shift: '⇧', Super: '⌘' } : { Control: 'Ctrl', Alt: 'Alt', Shift: 'Shift', Super: 'Win' };
  const arrows: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
  return keys.split('+').map((part) => names[part] ?? arrows[part] ?? part.replace(/^(?:Key|Digit)/u, '')).join(mac ? ' ' : ' + ');
}
