export type SessionSocketState = 'disconnected' | 'connecting' | 'connected' | 'kicked';

export interface SessionFrameEvent {
  type: 'configure' | 'pong' | 'kick' | 'lo';
  noopSeconds?: number;
  pingSeconds?: number;
  reason?: string;
  op?: number;
  txn?: number;
  body?: unknown;
}

export interface SessionSocketCallbacks {
  onState: (state: SessionSocketState, detail?: string) => void;
  onFrame: (ev: SessionFrameEvent) => void;
  onKick: (reason: string) => void;
}

/**
 * Manages the browser's /ws/session WebSocket to Strawberry's :10123 LO bridge.
 * Never auto-reconnects after a 0x1F duplicate-login kick (CONTRACT.md §1.2).
 */
export class SessionSocket {
  private ws: WebSocket | null = null;
  private kicked = false;
  private closedByUser = false;
  private readonly cb: SessionSocketCallbacks;

  constructor(cb: SessionSocketCallbacks) {
    this.cb = cb;
  }

  connect(): void {
    this.disconnect();
    this.kicked = false;
    this.closedByUser = false;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws/session`;
    this.cb.onState('connecting');

    const ws = new WebSocket(url);
    this.ws = ws;

    ws.addEventListener('message', (evt) => {
      if (typeof evt.data !== 'string') {
        return;
      }
      let msg: SessionFrameEvent;
      try {
        msg = JSON.parse(evt.data) as SessionFrameEvent;
      } catch {
        return;
      }
      if (msg.type === 'configure') {
        this.cb.onState('connected', `noop=${msg.noopSeconds ?? 20}s`);
      } else if (msg.type === 'kick') {
        this.kicked = true;
        this.cb.onState('kicked', msg.reason ?? 'duplicate_login');
        this.cb.onKick(msg.reason ?? 'duplicate_login');
      }
      this.cb.onFrame(msg);
    });

    ws.addEventListener('close', () => {
      if (this.ws === ws) {
        this.ws = null;
      }
      if (!this.kicked && !this.closedByUser) {
        this.cb.onState('disconnected');
      }
    });

    ws.addEventListener('error', () => {
      if (!this.kicked) {
        this.cb.onState('disconnected');
      }
    });
  }

  sendLO(op: number, txn: number, body: unknown): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.ws.send(JSON.stringify({ type: 'lo', op, txn, body }));
    return true;
  }

  disconnect(): void {
    this.closedByUser = true;
    if (this.ws) {
      try {
        this.ws.close(1000, 'client disconnect');
      } catch {
        // Ignore close errors.
      }
      this.ws = null;
    }
    this.cb.onState('disconnected');
  }
}
