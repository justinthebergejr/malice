import { clockSample, fromCode, parseMessage, toCode, type HostState, type Message } from './protocol';

export type Role = 'host' | 'guest';
export interface TogetherView { role: Role | null; people: number; connecting: boolean }

/** Finds each side's own public address; the music and messages never pass through it. */
const STUN = 'stun:stun.l.google.com:19302';
const MAX_GUESTS = 8;
const GATHER_MS = 4000;

/** One link per guest, straight between the two apps and encrypted by WebRTC. */
export class TogetherSession {
  private links = new Map<RTCPeerConnection, RTCDataChannel | null>();
  private invite: RTCPeerConnection | null = null;
  private role: Role | null = null;
  private last: HostState | null = null;
  private clock = { trip: Infinity, ahead: 0 };
  private pings: ReturnType<typeof setInterval> | null = null;

  constructor(private changed: (view: TogetherView) => void, private heard: (state: HostState, ahead: number) => void) {}

  view(): TogetherView {
    const people = [...this.links.values()].filter((channel) => channel?.readyState === 'open').length;
    return { role: this.role, people, connecting: this.role === 'guest' && people === 0 };
  }

  /** A code for one guest. Making another drops an invitation nobody answered. */
  async createInvite(): Promise<string> {
    if (this.role === 'guest') this.leave();
    if (this.view().people >= MAX_GUESTS) throw new Error(`Up to ${MAX_GUESTS} guests`);
    if (this.invite) this.drop(this.invite);
    this.role = 'host';
    const link = this.connect();
    this.invite = link;
    this.listen(link, link.createDataChannel('malice', { ordered: true }));
    await link.setLocalDescription(await link.createOffer());
    await gathered(link);
    this.emit();
    return toCode('offer', link.localDescription!.sdp);
  }

  async acceptReply(code: string): Promise<void> {
    const sdp = await fromCode('answer', code);
    if (!sdp || !this.invite) throw new Error('That isn’t a reply to this invite');
    try { await this.invite.setRemoteDescription({ type: 'answer', sdp }); }
    catch { throw new Error('That isn’t a reply to this invite'); }
    this.invite = null;
  }

  /** Joins with an invite and returns the reply for the host. */
  async join(code: string): Promise<string> {
    const sdp = await fromCode('offer', code);
    if (!sdp) throw new Error('That isn’t an invite');
    this.leave();
    this.role = 'guest';
    const link = this.connect();
    link.ondatachannel = ({ channel }) => { if (!this.links.get(link)) this.listen(link, channel); };
    try {
      await link.setRemoteDescription({ type: 'offer', sdp });
      await link.setLocalDescription(await link.createAnswer());
    } catch { this.leave(); throw new Error('That invite doesn’t work'); }
    await gathered(link);
    this.emit();
    return toCode('answer', link.localDescription!.sdp);
  }

  /** The host's state, to everyone; new guests get the last one as they arrive. */
  share(state: HostState): void {
    if (this.role !== 'host') return;
    this.last = state;
    for (const channel of this.links.values()) send(channel, { t: 'state', state });
  }

  leave(): void {
    for (const link of [...this.links.keys()]) this.drop(link, false);
    this.invite = null;
    this.role = null;
    this.last = null;
    this.clock = { trip: Infinity, ahead: 0 };
    if (this.pings) clearInterval(this.pings);
    this.pings = null;
    this.emit();
  }

  private connect(): RTCPeerConnection {
    const link = new RTCPeerConnection({ iceServers: [{ urls: STUN }] });
    this.links.set(link, null);
    link.onconnectionstatechange = () => { if (link.connectionState === 'failed' || link.connectionState === 'closed') this.drop(link); };
    return link;
  }

  private listen(link: RTCPeerConnection, channel: RTCDataChannel): void {
    this.links.set(link, channel);
    channel.onopen = () => {
      if (this.role === 'host' && this.last) send(channel, { t: 'state', state: this.last });
      if (this.role === 'guest') {
        const ping = () => send(channel, { t: 'ping', at: Date.now() });
        ping();
        this.pings ??= setInterval(ping, 5000);
      }
      this.emit();
    };
    channel.onclose = () => this.drop(link);
    channel.onmessage = ({ data }) => {
      const message = parseMessage(data);
      if (!message) return;
      if (this.role === 'host') {
        if (message.t === 'ping') send(channel, { t: 'pong', at: message.at, now: Date.now() });
      } else if (message.t === 'pong') {
        const sample = clockSample(message.at, message.now, Date.now());
        // Keep the best sample, but let it age so a changed clock is noticed.
        if (sample.trip >= 0 && sample.trip <= this.clock.trip * 1.2 + 5) this.clock = sample;
        else this.clock.trip *= 1.2;
      } else if (message.t === 'state') this.heard(message.state, Number.isFinite(this.clock.trip) ? this.clock.ahead : message.state.at - Date.now());
    };
  }

  private drop(link: RTCPeerConnection, tell = true): void {
    const channel = this.links.get(link);
    if (!this.links.delete(link)) return;
    if (this.invite === link) this.invite = null;
    if (channel) { channel.onopen = null; channel.onclose = null; channel.onmessage = null; }
    link.onconnectionstatechange = null;
    link.close();
    if (!tell) return;
    if (this.role === 'guest') this.leave();
    else this.emit();
  }

  private emit(): void { this.changed(this.view()); }
}

function send(channel: RTCDataChannel | null, message: Message): void {
  if (channel?.readyState !== 'open') return;
  try { channel.send(JSON.stringify(message)); } catch { /* closing */ }
}

function gathered(link: RTCPeerConnection): Promise<void> {
  if (link.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); link.removeEventListener('icegatheringstatechange', check); resolve(); };
    const check = () => { if (link.iceGatheringState === 'complete') done(); };
    const timer = setTimeout(done, GATHER_MS);
    link.addEventListener('icegatheringstatechange', check);
  });
}
