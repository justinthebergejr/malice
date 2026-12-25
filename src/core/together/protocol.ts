import { safeArtworkUrl } from '../library/artwork';
import type { MusicItem } from '../music/types';

/**
 * Listening together: what the host tells guests, and the codes that connect them. Only the
 * song and the position are sent; everyone streams it with their own app.
 */
export interface HostState {
  /** Null when the song can only be played by the host (a local file, their own server). */
  song: MusicItem | null;
  playing: boolean;
  /** Null when the host's position doesn't match the song's (watching its music video). */
  positionSec: number | null;
  rate: number;
  /** The host's clock when this was true. */
  at: number;
}
export type Message = { t: 'state'; state: HostState } | { t: 'ping'; at: number } | { t: 'pong'; at: number; now: number };

export const MAX_MESSAGE = 8_000;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const text = (value: unknown) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/gu, ' ').slice(0, 300) : '');

function parseSong(raw: unknown): MusicItem | null {
  const song = raw as Partial<MusicItem> | null;
  if (!song || typeof song !== 'object' || typeof song.id !== 'string' || !/^[\w-]{11}$/u.test(song.id) || !text(song.title)) return null;
  return {
    id: song.id, kind: 'song', title: text(song.title), artist: text(song.artist), album: text(song.album) || null,
    durationSec: finite(song.durationSec) ? Math.min(86_400, Math.max(0, song.durationSec)) : 0,
    artUrl: safeArtworkUrl(typeof song.artUrl === 'string' ? song.artUrl : null), available: true,
  } as MusicItem;
}

export function parseMessage(data: unknown): Message | null {
  if (typeof data !== 'string' || data.length > MAX_MESSAGE) return null;
  try {
    const raw = JSON.parse(data) as Record<string, unknown> | null;
    if (raw?.t === 'ping' && finite(raw.at)) return { t: 'ping', at: raw.at };
    if (raw?.t === 'pong' && finite(raw.at) && finite(raw.now)) return { t: 'pong', at: raw.at, now: raw.now };
    const state = raw?.t === 'state' ? raw.state as Partial<Record<keyof HostState, unknown>> | null : null;
    if (!state || !finite(state.at)) return null;
    return { t: 'state', state: {
      song: parseSong(state.song), playing: state.playing === true, at: state.at,
      positionSec: finite(state.positionSec) ? Math.min(86_400, Math.max(0, state.positionSec)) : null,
      rate: finite(state.rate) && state.rate >= 0.25 && state.rate <= 4 ? state.rate : 1,
    } };
  } catch { return null; }
}

/** How far the host's clock is ahead, from one ping: the shorter the trip, the better. */
export const clockSample = (sent: number, hostNow: number, received: number) => (
  { trip: received - sent, ahead: hostNow - (sent + received) / 2 });

/** Where the host is now, in the song. */
export function hostPosition(state: HostState, ahead: number, now: number): number | null {
  if (state.positionSec === null) return null;
  return state.positionSec + (state.playing ? Math.max(0, (now + ahead - state.at) / 1000) * state.rate : 0);
}

const MAX_DRIFT_SEC = 0.8;
export type GuestStep = { do: 'song'; song: MusicItem; at: number; playing: boolean } | { do: 'play'; at: number | null } | { do: 'pause' } | { do: 'seek'; at: number };

/**
 * What a guest should do. The host's changes are followed; between them, a guest's own pause
 * or song is left alone.
 */
export function guestStep(before: HostState | null, next: HostState, mine: { songId: string | null; playing: boolean; positionSec: number; rate: number }, ahead: number, now: number): GuestStep | null {
  const at = hostPosition(next, ahead, now);
  if (!next.song) return mine.playing && before?.song ? { do: 'pause' } : null;
  if (next.song.id !== before?.song?.id && next.song.id !== mine.songId) return { do: 'song', song: next.song, at: at ?? 0, playing: next.playing };
  if (next.song.id !== mine.songId) return null;
  if (next.playing !== before?.playing && next.playing !== mine.playing) return next.playing ? { do: 'play', at } : { do: 'pause' };
  if (at !== null && mine.playing && next.playing && mine.rate === next.rate && Math.abs(at - mine.positionSec) > MAX_DRIFT_SEC) return { do: 'seek', at };
  return null;
}

// ---- Connection codes -------------------------------------------------------------------

const PREFIX = { offer: 'malice-invite.', answer: 'malice-reply.' } as const;
export type CodeKind = keyof typeof PREFIX;
const MAX_SDP = 20_000;

async function pipe(bytes: Uint8Array<ArrayBuffer>, through: GenericTransformStream, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = (new Blob([bytes]).stream().pipeThrough(through) as ReadableStream<Uint8Array>).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { await reader.cancel(); throw new Error('too large'); }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

export async function toCode(kind: CodeKind, sdp: string): Promise<string> {
  const packed = await pipe(new TextEncoder().encode(sdp), new CompressionStream('deflate-raw'), MAX_SDP);
  return PREFIX[kind] + btoa(String.fromCharCode(...packed)).replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=+$/u, '');
}

export async function fromCode(kind: CodeKind, code: string): Promise<string | null> {
  const clean = code.replace(/\s+/gu, '');
  if (!clean.startsWith(PREFIX[kind]) || clean.length > MAX_SDP) return null;
  try {
    const packed = atob(clean.slice(PREFIX[kind].length).replace(/-/gu, '+').replace(/_/gu, '/'));
    const sdp = new TextDecoder().decode(await pipe(Uint8Array.from(packed, (char) => char.charCodeAt(0)), new DecompressionStream('deflate-raw'), MAX_SDP));
    return sdp.startsWith('v=0') ? sdp : null;
  } catch { return null; }
}
