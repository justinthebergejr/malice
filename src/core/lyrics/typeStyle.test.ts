// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import {
  DEFAULT_TYPE_STYLE, clearTypeStyle, parseTypeStyle, resetTypeStylesForTests, saveTypeStyle, typeStyleAt, typeStyleFor,
} from './typeStyle';

beforeEach(() => { localStorage.clear(); resetTypeStylesForTests(); });

it('falls back to the default for anything malformed', () => {
  expect(parseTypeStyle(null)).toEqual(DEFAULT_TYPE_STYLE);
  const style = parseTypeStyle({ background: 'neon', bg1: 'red', text: '#ABCDEF', highlight: 'nope', font: 'comic' });
  expect(style.background).toBe('auto');
  expect(style.bg1).toBe(DEFAULT_TYPE_STYLE.bg1);
  expect(style.text).toBe('#abcdef');
  expect(style.highlight).toBe('');
  expect(style.font).toBe('default');
});

it('prefers the song, then the album, then everywhere, and persists', () => {
  expect(typeStyleFor('s1', 'a1').scope).toBeNull();
  saveTypeStyle('global', null, { ...DEFAULT_TYPE_STYLE, font: 'mono' });
  expect(typeStyleFor('s1', 'a1')).toMatchObject({ scope: 'global', style: { font: 'mono' } });
  saveTypeStyle('album', 'a1', { ...DEFAULT_TYPE_STYLE, font: 'serif' });
  expect(typeStyleFor('s1', 'a1')).toMatchObject({ scope: 'album', style: { font: 'serif' } });
  expect(typeStyleFor('s2', 'a2').scope).toBe('global');
  saveTypeStyle('song', 's1', { ...DEFAULT_TYPE_STYLE, background: 'solid', bg1: '#112233' });
  expect(typeStyleFor('s1', 'a1')).toMatchObject({ scope: 'song', style: { background: 'solid', bg1: '#112233' } });

  resetTypeStylesForTests();
  expect(typeStyleAt('song', 's1')?.bg1).toBe('#112233');
  clearTypeStyle('song', 's1');
  expect(typeStyleFor('s1', 'a1').scope).toBe('album');
});
