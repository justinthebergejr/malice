/**
 * Playlist covers the listener picked, kept on this device only (YouTube Music keeps its
 * own cover). Each is a square JPEG made here from the chosen image, stored as a
 * `data:image/jpeg` URL; only URLs made by this module count as safe artwork.
 */
const KEY = 'malice.playlistCovers';
const MAX_COVERS = 40;
const MAX_URL = 400_000;
const SIZE = 600;
const MAX_FILE = 25 * 1024 * 1024;

const key = (id: string) => id.replace(/^VL/u, '');
let covers: Record<string, string> = read();
const made = new Set(Object.values(covers));
const listeners = new Set<() => void>();

function valid(url: unknown): url is string {
  return typeof url === 'string' && url.length <= MAX_URL && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/u.test(url);
}

function read(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([id, url]) => id.length > 0 && id.length < 200 && valid(url))
      .slice(0, MAX_COVERS));
  } catch { return {}; }
}

function save(next: Record<string, string>): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { return false; }
  covers = next;
  made.clear();
  for (const url of Object.values(next)) made.add(url);
  for (const listener of listeners) listener();
  return true;
}

/** A cover this module made (and still keeps); `safeArtworkUrl` lets exactly these through. */
export function isCustomCoverUrl(value: string): boolean { return made.has(value); }

export function customCover(id: string): string | null { return covers[key(id)] ?? null; }
export function customCovers(): Readonly<Record<string, string>> { return covers; }
export function subscribeCustomCovers(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function clearCustomCover(id: string): void {
  if (!covers[key(id)]) return;
  const next = { ...covers };
  delete next[key(id)];
  save(next);
}

/** Square-crop and shrink an image file to the stored JPEG. */
export async function coverFromFile(file: Blob): Promise<string> {
  if (file.size > MAX_FILE || !/^image\/(png|jpeg|webp|gif|bmp)$/u.test(file.type)) throw new Error('Choose a PNG, JPEG, WebP or GIF image');
  const bitmap = await createImageBitmap(file);
  try {
    const side = Math.min(bitmap.width, bitmap.height);
    if (side < 16) throw new Error('That image is too small');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not read that image');
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
    for (const quality of [0.86, 0.72, 0.6]) {
      const url = canvas.toDataURL('image/jpeg', quality);
      if (valid(url)) return url;
    }
    throw new Error('Could not read that image');
  } finally { bitmap.close(); }
}

/** Keep a cover made by `coverFromFile`. False when there's no room left to save it. */
export function setCustomCover(id: string, url: string): boolean {
  if (!valid(url)) return false;
  const next = { ...covers, [key(id)]: url };
  const ids = Object.keys(next);
  if (ids.length > MAX_COVERS) delete next[ids[0] === key(id) ? ids[1] : ids[0]];
  return save(next);
}

/** Open the system picker for one image. Resolves null if the listener cancels. */
export function pickImage(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/webp,image/gif';
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
}

export function resetCustomCoversForTests(): void { covers = read(); made.clear(); for (const url of Object.values(covers)) made.add(url); }
