import { expect, it } from 'vitest';
import { clockSample, fromCode, guestStep, hostPosition, parseMessage, toCode, type HostState } from './protocol';

const song = { id: 'dQw4w9WgXcQ', kind: 'song', title: 'One', artist: 'A', album: null, durationSec: 200, artUrl: null, available: true } as NonNullable<HostState['song']>;
const other = { ...song, id: 'aaaaaaaaaaa' };
const state = (patch: Partial<HostState> = {}): HostState => ({ song, playing: true, positionSec: 10, rate: 1, at: 1000, ...patch });
const mine = { songId: 'dQw4w9WgXcQ', playing: true, positionSec: 12, rate: 1 };

it('accepts only well-formed messages', () => {
  expect(parseMessage(JSON.stringify({ t: 'state', state: state() }))).toEqual({ t: 'state', state: state() });
  const odd = parseMessage(JSON.stringify({ t: 'state', state: { ...state(), song: { ...song, id: '../../x' }, positionSec: 'x', rate: 900 } }));
  expect(odd).toMatchObject({ state: { song: null, positionSec: null, rate: 1 } });
  const art = parseMessage(JSON.stringify({ t: 'state', state: state({ song: { ...song, artUrl: 'https://evil.example/x.png' } }) }));
  expect(art?.t === 'state' && art.state.song?.artUrl).toBeNull();
  for (const bad of ['', 'null', '{"t":"run"}', '{"t":"ping"}', 'x'.repeat(9000), 5]) expect(parseMessage(bad)).toBeNull();
});

it('works out the host position across different clocks', () => {
  // The host's clock is 5 s ahead and the trip takes 100 ms each way.
  expect(clockSample(1000, 6100, 1200)).toEqual({ trip: 200, ahead: 5000 });
  expect(hostPosition(state({ at: 6000 }), 5000, 3000)).toBe(12);
  expect(hostPosition(state({ at: 6000, playing: false }), 5000, 3000)).toBe(10);
});

it('follows the host and leaves a guest’s own pause alone', () => {
  const now = 3000; // the host is at 12
  expect(guestStep(null, state(), { ...mine, songId: null, playing: false }, 0, now)).toEqual({ do: 'song', song, at: 12, playing: true });
  expect(guestStep(state(), state(), mine, 0, now)).toBeNull();
  expect(guestStep(state(), state(), { ...mine, positionSec: 9 }, 0, now)).toEqual({ do: 'seek', at: 12 });
  expect(guestStep(state(), state(), { ...mine, playing: false }, 0, now)).toBeNull();
  expect(guestStep(state(), state({ playing: false }), mine, 0, now)).toEqual({ do: 'pause' });
  expect(guestStep(state({ playing: false }), state(), { ...mine, playing: false }, 0, now)).toEqual({ do: 'play', at: 12 });
  expect(guestStep(state(), state(), { ...mine, songId: 'other' }, 0, now)).toBeNull();
  expect(guestStep(state(), state({ song: other }), mine, 0, now)).toMatchObject({ do: 'song', song: other });
  expect(guestStep(state(), state({ song: null }), mine, 0, now)).toEqual({ do: 'pause' });
  expect(guestStep(state(), state({ positionSec: null }), { ...mine, positionSec: 90 }, 0, now)).toBeNull();
  expect(guestStep(state(), state({ rate: 1.5 }), { ...mine, positionSec: 90 }, 0, now)).toBeNull();
});

it('packs connection details into a code and refuses anything else', async () => {
  const sdp = `v=0\r\n${'a=candidate:1 1 udp 1 192.168.1.2 5000 typ host\r\n'.repeat(5)}`;
  const code = await toCode('offer', sdp);
  expect(await fromCode('offer', `  ${code.slice(0, 40)}\n${code.slice(40)} `)).toBe(sdp);
  expect(await fromCode('answer', code)).toBeNull();
  expect(await fromCode('offer', 'malice-invite.nonsense')).toBeNull();
  expect(await fromCode('offer', await toCode('offer', 'hello'))).toBeNull();
});
