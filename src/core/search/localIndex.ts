import type { MusicItem } from '../music/types';

/** Lowercase, no accents or punctuation, so "Beyoncé" matches "beyonce". */
export function fold(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/**
 * A word index over songs, albums, artists and playlists already known to the app. Words
 * are kept sorted, so a prefix is found by binary search however large the library is.
 */
export class LocalIndex {
  private readonly items: MusicItem[] = [];
  private readonly titles: string[] = [];
  private readonly words: string[];
  private readonly postings = new Map<string, number[]>();

  constructor(items: Iterable<MusicItem>) {
    const seen = new Set<string>();
    for (const item of items) {
      const key = `${item.kind}:${item.id}`;
      if (!item.id || seen.has(key)) continue;
      seen.add(key);
      const at = this.items.push(item) - 1;
      this.titles.push(fold(item.title));
      for (const word of new Set(fold(`${item.title} ${item.artist} ${item.album ?? ''}`).split(' '))) {
        if (!word) continue;
        const list = this.postings.get(word);
        if (list) list.push(at); else this.postings.set(word, [at]);
      }
    }
    this.words = [...this.postings.keys()].sort();
  }

  get size(): number { return this.items.length; }

  /** Items containing every word of the query (the start of a word is enough), best first. */
  search(query: string, limit = 20): MusicItem[] {
    const folded = fold(query);
    if (!folded) return [];
    let matches: Set<number> | null = null;
    for (const term of folded.split(' ')) {
      const found = new Set<number>();
      for (let at = this.lowerBound(term); at < this.words.length && this.words[at].startsWith(term); at += 1) {
        for (const item of this.postings.get(this.words[at])!) if (!matches || matches.has(item)) found.add(item);
      }
      matches = found;
      if (!found.size) return [];
    }
    const rank = (at: number) => (this.titles[at] === folded ? 0 : this.titles[at].startsWith(folded) ? 1 : ` ${this.titles[at]}`.includes(` ${folded}`) ? 2 : 3);
    return [...matches!].map((at) => ({ at, rank: rank(at) })).sort((a, b) => a.rank - b.rank || a.at - b.at)
      .slice(0, limit).map(({ at }) => this.items[at]);
  }

  private lowerBound(term: string): number {
    let low = 0;
    let high = this.words.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.words[middle] < term) low = middle + 1; else high = middle;
    }
    return low;
  }
}
