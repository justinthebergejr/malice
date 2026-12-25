import { invoke } from './bridge';

export interface LineExtra { translated: string; romanized: string }

/** Languages offered for translated lyrics, by the code the service uses. */
export const LYRIC_LANGUAGES = [
  ['en', 'English'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['it', 'Italiano'], ['pt', 'Português'],
  ['nl', 'Nederlands'], ['pl', 'Polski'], ['tr', 'Türkçe'], ['ru', 'Русский'], ['uk', 'Українська'], ['ar', 'العربية'],
  ['hi', 'हिन्दी'], ['id', 'Indonesia'], ['vi', 'Tiếng Việt'], ['ja', '日本語'], ['ko', '한국어'], ['zh-CN', '简体中文'], ['zh-TW', '繁體中文'],
] as const;

const same = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/** One entry per line. Text that only repeats the lyric is left out. */
export async function translateLines(lines: string[], target: string): Promise<LineExtra[]> {
  const raw = await invoke<{ language?: unknown; translated?: unknown; romanized?: unknown }>('lyrics_translate', {
    lines: lines.slice(0, 400).map((line) => line.slice(0, 300)), target,
  });
  const text = (list: unknown, at: number) => (Array.isArray(list) && typeof list[at] === 'string' ? list[at].slice(0, 1000) : '');
  const already = raw.language === target;
  return lines.map((line, at) => {
    const translated = text(raw.translated, at);
    const romanized = text(raw.romanized, at);
    return { translated: already || same(translated, line) ? '' : translated, romanized: same(romanized, line) ? '' : romanized };
  });
}
