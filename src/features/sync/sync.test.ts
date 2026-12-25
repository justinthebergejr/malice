// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { clearHistory, getHistory, recordListen, resetHistoryForTests } from '../../core/history/history';
import { getSmart, resetSmartForTests, saveSmart, STARTERS, deleteSmart } from '../../core/library/smart';
import { getSettings, resetSettingsForTests, updateSettings } from '../../core/settings/settings';
import { getPins, resetPinsForTests, togglePin } from '../library/pins';
import { mergeDocuments } from './sync';

/** Two devices in one test: each keeps its own storage, swapped in before it acts. */
const devices: Record<string, Record<string, string>> = {};
function as<T>(name: string, act: () => T): T {
  localStorage.clear();
  for (const [key, value] of Object.entries(devices[name] ?? {})) localStorage.setItem(key, value);
  resetHistoryForTests(); resetSmartForTests(); resetSettingsForTests(); resetPinsForTests();
  const result = act();
  devices[name] = Object.fromEntries(Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)!]));
  return result;
}
const song = (id: string) => ({ id, kind: 'song' as const, title: id, artist: 'x', album: null, durationSec: 100, artUrl: null, available: true });

beforeEach(() => { for (const name of Object.keys(devices)) delete devices[name]; });

it('brings two devices to the same place and keeps private switches private', () => {
  const mac = as('mac', () => {
    updateSettings({ customAccent: '#112233', colorScheme: 'custom', controlApi: true, lyricsTranslate: 'en' });
    saveSmart({ ...STARTERS[0], id: 'mine', name: 'Mine' });
    togglePin('PLone');
    recordListen(song('aaaaaaaaaaa'), 60, 60_000_000);
    return mergeDocuments([]);
  });
  expect(mac).not.toContain('controlApi');
  const pc = as('pc', () => {
    recordListen(song('bbbbbbbbbbb'), 60, 120_000_000);
    const text = mergeDocuments([mac]);
    expect(getSettings()).toMatchObject({ customAccent: '#112233', colorScheme: 'custom', controlApi: false, lyricsTranslate: 'off' });
    expect(getSmart().map((entry) => entry.id)).toContain('mine');
    expect(getPins()).toEqual(['PLone']);
    expect(getHistory().map((play) => play.item.id)).toEqual(['aaaaaaaaaaa', 'bbbbbbbbbbb']);
    expect(mergeDocuments([mac])).toBe(text);
    return text;
  });
  const back = as('mac', () => mergeDocuments([pc]));
  expect(as('pc', () => mergeDocuments([back]))).toBe(back);

  // The PC removes and changes things; the Mac follows, and nothing comes back.
  const changed = as('pc', () => {
    deleteSmart('mine'); togglePin('PLone'); updateSettings({ customAccent: '#445566' }); clearHistory();
    return mergeDocuments([back]);
  });
  const final = as('mac', () => {
    const text = mergeDocuments([changed]);
    expect(getSmart().some((entry) => entry.id === 'mine')).toBe(false);
    expect(getPins()).toEqual([]);
    expect(getHistory()).toEqual([]);
    expect(getSettings().customAccent).toBe('#445566');
    return text;
  });
  expect(as('pc', () => mergeDocuments([final]))).toBe(final);
});
