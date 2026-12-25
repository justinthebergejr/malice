// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { clearCrashes, getCrashes, issueUrl, redact, reportText, saveCrash } from './report';

beforeEach(() => localStorage.clear());

it('removes names, addresses, IDs, links and tokens', () => {
  const text = redact('ENOENT /Users/ada/Music/x.m4a C:\\Users\\Ada Lovelace\\y at https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123 '
    + 'ada@example.com yt:dQw4w9WgXcQ 192.168.1.20:8096 token ya29a0AfH6SMBxyz1234567890abcd at f (tauri://localhost/assets/index-4f.js:1:200)');
  for (const secret of ['ada/', 'Ada', 'example.com', 'dQw4', 'PL123', '192.168', 'ya29']) expect(text).not.toContain(secret);
  expect(text).toContain('index-4f.js:1:200');
});

it('keeps each crash once, newest last, and only builds a link', () => {
  for (let n = 0; n < 7; n += 1) saveCrash(new Error(`bad ${n}`), n);
  saveCrash(new Error('bad 6'), 99);
  expect(getCrashes().map((crash) => crash.message)).toEqual(['Error: bad 2', 'Error: bad 3', 'Error: bad 4', 'Error: bad 5', 'Error: bad 6']);
  const text = reportText(getCrashes().slice(-1), '1.2.0', 'macOS');
  expect(text).toContain('Malice 1.2.0 · macOS\n\n1970-01-01T00:00Z\nError: bad 6');
  const url = new URL(issueUrl(text));
  expect(url.origin + url.pathname).toBe('https://github.com/justinthebergejr/malice/issues/new');
  expect(url.searchParams.get('title')).toBe('Crash: Error: bad 6');
  clearCrashes();
  expect(getCrashes()).toEqual([]);
});
