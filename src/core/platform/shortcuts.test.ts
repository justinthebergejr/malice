import { expect, it } from 'vitest';
import { keysFromEvent, keysLabel, parseShortcuts } from './shortcuts';

const press = (code: string, held: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {}) =>
  keysFromEvent({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...held });

it('records a combination only with a real modifier and a usable key', () => {
  expect(press('KeyP', { ctrlKey: true, altKey: true })).toBe('Control+Alt+KeyP');
  expect(press('KeyP')).toBeNull();
  expect(press('KeyP', { shiftKey: true })).toBeNull();
  expect(press('ControlLeft', { ctrlKey: true })).toBeNull();
});

it('keeps valid saved shortcuts and drops the rest', () => {
  expect(parseShortcuts({ next: 'Super+ArrowRight', previous: 'ArrowLeft', 'volume-up': 'Shift+KeyA', other: 'Alt+KeyA', 'play-pause': 3 }))
    .toEqual({ next: 'Super+ArrowRight' });
});

it('names keys the way each system does', () => {
  expect(keysLabel('Alt+Super+ArrowRight', true)).toBe('⌥ ⌘ →');
  expect(keysLabel('Control+Shift+Digit1', false)).toBe('Ctrl + Shift + 1');
});
