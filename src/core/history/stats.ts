import type { MusicItem } from '../music/types';
import type { Play } from './history';

export type StatsRange = 'week' | 'month' | 'year' | 'all';
export interface SongCount { item: MusicItem; plays: number; seconds: number }
export interface ArtistCount { name: string; id: string | null; plays: number; seconds: number; artUrl: string | null }
export interface Stats {
  seconds: number; plays: number; songs: SongCount[]; artists: ArtistCount[];
  /** Seconds per bar: days of the week or month, months of the year, or years. */
  bars: { label: string; seconds: number }[];
}

export function rangeStart(range: StatsRange, now: Date): number {
  if (range === 'all') return 0;
  if (range === 'year') return new Date(now.getFullYear(), 0, 1).getTime();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - (range === 'week' ? 6 : 29)).getTime();
}

/** "Artist • Album • 1.2M plays" from a list row: only the artist part. */
const leadArtist = (item: MusicItem) => item.artists?.[0]?.name ?? item.artist.split(' • ')[0].trim();

export function computeStats(history: Play[], range: StatsRange, now = new Date()): Stats {
  const from = rangeStart(range, now);
  const songs = new Map<string, SongCount>();
  const artists = new Map<string, ArtistCount>();
  const inRange = history.filter((play) => play.at >= from && play.at <= now.getTime());
  let seconds = 0;
  for (const play of inRange) {
    seconds += play.seconds;
    const song = songs.get(play.item.id) ?? { item: play.item, plays: 0, seconds: 0 };
    song.plays += 1;
    song.seconds += play.seconds;
    songs.set(play.item.id, song);
    const name = leadArtist(play.item);
    if (!name) continue;
    const key = name.toLocaleLowerCase();
    const artist = artists.get(key) ?? { name, id: null, plays: 0, seconds: 0, artUrl: play.item.artUrl };
    artist.id ??= play.item.artists?.[0]?.id ?? null;
    artist.plays += 1;
    artist.seconds += play.seconds;
    artists.set(key, artist);
  }
  const most = (a: { plays: number; seconds: number }, b: { plays: number; seconds: number }) => b.plays - a.plays || b.seconds - a.seconds;
  return {
    seconds, plays: inRange.length, songs: [...songs.values()].sort(most), artists: [...artists.values()].sort(most),
    bars: bars(inRange, range, now),
  };
}

function bars(history: Play[], range: StatsRange, now: Date): Stats['bars'] {
  const labels: { key: string; label: string }[] = [];
  let keyOf: (date: Date) => string;
  if (range === 'week' || range === 'month') {
    keyOf = (date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
    for (let back = range === 'week' ? 6 : 29; back >= 0; back -= 1) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
      labels.push({ key: keyOf(day), label: day.toLocaleDateString(undefined, range === 'week' ? { weekday: 'short' } : { month: 'short', day: 'numeric' }) });
    }
  } else if (range === 'year') {
    keyOf = (date) => String(date.getMonth());
    for (let month = 0; month <= now.getMonth(); month += 1) {
      labels.push({ key: String(month), label: new Date(now.getFullYear(), month, 1).toLocaleDateString(undefined, { month: 'short' }) });
    }
  } else {
    keyOf = (date) => String(date.getFullYear());
    const first = history.length ? new Date(Math.min(...history.slice(0, 1).map((play) => play.at))).getFullYear() : now.getFullYear();
    for (let year = first; year <= now.getFullYear(); year += 1) labels.push({ key: String(year), label: String(year) });
  }
  const totals = new Map<string, number>();
  for (const play of history) {
    const key = keyOf(new Date(play.at));
    totals.set(key, (totals.get(key) ?? 0) + play.seconds);
  }
  return labels.map(({ key, label }) => ({ label, seconds: totals.get(key) ?? 0 }));
}

export function listeningTime(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
