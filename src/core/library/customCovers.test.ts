// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { safeArtworkUrl } from './artwork';
import { clearCustomCover, customCover, resetCustomCoversForTests, setCustomCover } from './customCovers';

const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD';

beforeEach(() => { localStorage.clear(); resetCustomCoversForTests(); });

it('keeps a picked cover per playlist and only lets covers it made through as artwork', () => {
  expect(safeArtworkUrl(jpeg)).toBeNull();
  expect(setCustomCover('VLPLabc', jpeg)).toBe(true);
  expect(customCover('PLabc')).toBe(jpeg);
  expect(safeArtworkUrl(jpeg)).toBe(jpeg);
  expect(safeArtworkUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull();
  resetCustomCoversForTests();
  expect(customCover('VLPLabc')).toBe(jpeg);
  clearCustomCover('PLabc');
  expect(customCover('PLabc')).toBeNull();
  expect(safeArtworkUrl(jpeg)).toBeNull();
});

it('refuses anything that is not a JPEG data URL', () => {
  expect(setCustomCover('PLx', 'https://i.ytimg.com/vi/x/default.jpg')).toBe(false);
  expect(setCustomCover('PLx', 'data:text/html;base64,PGh0bWw+')).toBe(false);
  expect(customCover('PLx')).toBeNull();
});
