import { useEffect, useMemo, useState } from 'react';
import type { Lyrics } from '../../core/lyrics/types';
import { translateLines, type LineExtra } from '../../core/platform/translate';
import { useSettings } from '../settings/useSettings';

const MAX_REMEMBERED = 64;
const known = new Map<string, Promise<LineExtra[]>>();

/** Translation and romanization per lyric line, when switched on in Settings. */
export function useTranslation(lyrics: Lyrics | null): LineExtra[] | null {
  const [{ lyricsTranslate: target, lyricsRomanize: romanize }] = useSettings();
  const wanted = target !== 'off' || romanize;
  const text = useMemo(() => (lyrics && wanted && !lyrics.instrumental ? lyrics.lines.map((line) => line.text) : null), [lyrics, wanted]);
  const [found, setFound] = useState<{ text: string[]; extras: LineExtra[] } | null>(null);
  useEffect(() => {
    if (!text?.some((line) => line.trim())) return;
    const language = target === 'off' ? 'en' : target;
    const key = `${language}\n${text.join('\n')}`;
    let job = known.get(key);
    if (!job) {
      if (known.size >= MAX_REMEMBERED) known.delete(known.keys().next().value as string);
      job = translateLines(text, language);
      known.set(key, job);
      job.catch(() => known.delete(key));
    }
    let active = true;
    job.then((extras) => { if (active) setFound({ text, extras }); }, () => undefined);
    return () => { active = false; };
  }, [target, text]);
  return useMemo(() => (found && found.text === text ? found.extras.map((extra) => ({
    translated: target === 'off' ? '' : extra.translated, romanized: romanize ? extra.romanized : '',
  })) : null), [found, romanize, target, text]);
}
