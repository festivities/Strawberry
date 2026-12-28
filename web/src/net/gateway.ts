import { pbFirstNumber } from './proto';

type Frame = { msgid: number; body: Uint8Array } | 'open' | 'closed' | null;

/** `G` frames of one agent: type byte, 8-byte session id, then for data a big-endian message id and the body. */
export function encodeFrame(agent: number, sid: Uint8Array, msgid?: number, body: Uint8Array = new Uint8Array(0)): Uint8Array {
  const data = msgid !== undefined;
  const out = new Uint8Array(data ? 12 + body.length : 10);
  out[0] = 0x47;
  out[1] = ((agent - 1) << 3) | (data ? 0 : 1);
  out.set(sid, 2);
  if (data) {
    out[10] = msgid >> 8;
    out[11] = msgid & 0xff;
    out.set(body, 12);
  }
  return out;
}

export function decodeFrame(agent: number, f: Uint8Array): Frame {
  if (f.length < 10 || f[0] !== 0x47 || f[1] >> 3 !== agent - 1) return null;
  const kind = f[1] & 7;
  if (kind === 1) return 'open';
  if (kind === 5) return 'closed';
  return kind === 0 && f.length >= 12 ? { msgid: (f[10] << 8) | f[11], body: f.subarray(12) } : null;
}

/** One logged-in gateway agent (Circle 8, Treasure World 9). The bridge fills in the login's key and avatar id. */
export class AgentLink {
  private readonly ws: WebSocket;
  private readonly sid = crypto.getRandomValues(new Uint8Array(8));
  private waiting: Array<{ msgid: number; done: (b: Uint8Array) => void; fail: (e: Error) => void }> = [];
  private readonly agent: number;
  private ended = false;

  /** `onPush` gets every message nobody asked for, `onEnd` one call when the link drops by itself. */
  constructor(agent: number, onPush: (msgid: number, body: Uint8Array) => void, onEnd: () => void) {
    this.agent = agent;
    this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws/gateway`);
    this.ws.binaryType = 'arraybuffer';
    this.ws.onopen = () => this.ws.send(encodeFrame(agent, this.sid) as BufferSource);
    this.ws.onmessage = (ev) => {
      if (!(ev.data instanceof ArrayBuffer)) return;
      const frame = decodeFrame(agent, new Uint8Array(ev.data));
      if (frame === 'open') this.send(0);
      else if (frame === 'closed') this.ws.close();
      else if (frame) {
        const at = this.waiting.findIndex((w) => w.msgid === frame.msgid);
        if (at >= 0) this.waiting.splice(at, 1)[0].done(frame.body);
        else onPush(frame.msgid, frame.body);
      }
    };
    this.ws.onclose = () => {
      const ended = this.ended;
      this.close();
      if (!ended) onEnd();
    };
  }

  get isOpen(): boolean {
    return !this.ended;
  }

  /** Resolves with the login's result code. */
  login(): Promise<number> {
    return this.reply(0).then((b) => pbFirstNumber(b, 1));
  }

  send(msgid: number, body?: Uint8Array): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(encodeFrame(this.agent, this.sid, msgid, body) as BufferSource);
  }

  ask(msgid: number, body: Uint8Array | undefined, replyId: number): Promise<Uint8Array> {
    const reply = this.reply(replyId);
    this.send(msgid, body);
    return reply;
  }

  private reply(msgid: number): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
      if (this.ended) return reject(new Error('closed'));
      const entry = {
        msgid,
        done: (b: Uint8Array) => (clearTimeout(timer), resolve(b)),
        fail: (e: Error) => (clearTimeout(timer), reject(e)),
      };
      const timer = setTimeout(() => {
        this.waiting = this.waiting.filter((w) => w !== entry);
        reject(new Error('timed out'));
      }, 8000);
      this.waiting.push(entry);
    });
  }

  close(): void {
    this.ended = true;
    this.ws.close();
    const left = this.waiting;
    this.waiting = [];
    left.forEach((w) => w.fail(new Error('closed')));
  }
}
