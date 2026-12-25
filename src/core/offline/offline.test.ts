// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import type { Track } from '../library/types';
import type { MusicItem } from '../music/types';
import { cacheName, getOffline, isOffline, offlineIds, removeOffline, resetOfflineForTests, saveOffline } from './offline';

const track = (id: string, source: Track['source'] = 'youtube'): Track => ({ id, title: id, artist: null, album: null, durationSec: 1, source, artUrl: null, filePath: null, addedAt: 0 });
const playlist: MusicItem = { id: 'VLPLx', kind: 'playlist', title: 'P', artist: '', album: null, durationSec: 0, artUrl: null, available: true };
const jf = 'a'.repeat(32);
beforeEach(() => { localStorage.clear(); resetOfflineForTests(); });

it('remembers saved playlists and the cache names to keep', () => {
  expect(saveOffline(playlist, [track('yt:abcdefghijk'), track(`jf:${jf}`, 'jellyfin'), track('local:x', 'local')])).toBe(true);
  resetOfflineForTests();
  expect(getOffline()[0].tracks).toHaveLength(2);
  expect(isOffline('PLx')).toBe(true);
  expect(offlineIds()).toEqual(['abcdefghijk', `jf-${jf}`]);
  removeOffline('PLx');
  expect(offlineIds()).toEqual([]);
});

it('has nothing to keep for local files or an empty playlist', () => {
  expect(cacheName('local:x')).toBeNull();
  expect(saveOffline(playlist, [])).toBe(false);
});
