export type SessionSocketState = 'disconnected' | 'connecting' | 'connected' | 'kicked';

export interface ChatReplyEnvelope<T = Record<string, unknown>> {
  resultCode: number;
  resultMsg?: string;
  payload?: T;
}

export interface PushNotification {
  catg?: string;
  msgid?: string;
  sender?: string;
  content?: string;
  badge?: number;
  params?: {
    command?: number;
    userId?: string;
    pType?: string;
    badgeInfo?: Record<string, number>;
    payload?: {
      msgSn?: number;
      sndr?: string;
      roomId?: string;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
}

export interface SessionFrameEvent {
  type: 'configure' | 'pong' | 'kick' | 'lo' | 'chat_reply' | 'push';
  noopSeconds?: number;
  pingSeconds?: number;
  reason?: string;
  op?: number;
  txn?: number;
  status?: number;
  body?: unknown;
}

export interface SessionSocketCallbacks {
  onState: (state: SessionSocketState, detail?: string) => void;
  onFrame: (ev: SessionFrameEvent) => void;
  onKick: (reason: string) => void;
  onPush?: (push: PushNotification) => void;
}

interface PendingChatCall {
  resolve: (reply: ChatReplyEnvelope<Record<string, unknown>>) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Manages the browser's /ws/session WebSocket to Strawberry's :10123 LO bridge.
 * Handles 1:1 DM request/reply matching (0x0A/0x1A) and live push delivery (0x1B).
 * Never auto-reconnects after a 0x1F duplicate-login kick (CONTRACT.md §1.2).
 */
export class SessionSocket {
  private ws: WebSocket | null = null;
  private state: SessionSocketState = 'disconnected';
  private kicked = false;
  private closedByUser = false;
  private nextTxn = 10;
  private readonly pending = new Map<number, PendingChatCall>();
  private readonly pushListeners = new Set<(push: PushNotification) => void>();
  private readonly cb: SessionSocketCallbacks;

  constructor(cb: SessionSocketCallbacks) {
    this.cb = cb;
  }

  getState(): SessionSocketState {
    return this.state;
  }

  isConnected(): boolean {
    return this.state === 'connected' && this.ws?.readyState === WebSocket.OPEN;
  }

  onPush(listener: (push: PushNotification) => void): () => void {
    this.pushListeners.add(listener);
    return () => {
      this.pushListeners.delete(listener);
    };
  }

  connect(): void {
    this.disconnect();
    this.kicked = false;
    this.closedByUser = false;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws/session`;
    this.setState('connecting');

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
      this.handleIncoming(msg);
    });

    ws.addEventListener('close', () => {
      if (this.ws === ws) {
        this.ws = null;
      }
      this.rejectAllPending(new Error('Session socket closed'));
      if (!this.kicked && !this.closedByUser) {
        this.setState('disconnected');
      }
    });

    ws.addEventListener('error', () => {
      if (!this.kicked) {
        this.setState('disconnected');
      }
    });
  }

  /** Exposed for deterministic unit tests as well as WebSocket message dispatch. */
  handleIncoming(msg: SessionFrameEvent): void {
    if (msg.type === 'configure') {
      this.setState('connected', `noop=${msg.noopSeconds ?? 20}s`);
    } else if (msg.type === 'kick') {
      this.kicked = true;
      this.rejectAllPending(new Error('Signed in on another device'));
      this.setState('kicked', msg.reason ?? 'duplicate_login');
      this.cb.onKick(msg.reason ?? 'duplicate_login');
    } else if (msg.type === 'chat_reply' && typeof msg.txn === 'number') {
      const call = this.pending.get(msg.txn);
      if (call) {
        this.pending.delete(msg.txn);
        clearTimeout(call.timer);
        if (msg.status && msg.status !== 200) {
          call.reject(new Error(`Chat server status ${msg.status}`));
        } else {
          const env = (msg.body ?? {}) as ChatReplyEnvelope<Record<string, unknown>>;
          call.resolve(env);
        }
      }
    } else if (msg.type === 'push' && msg.body && typeof msg.body === 'object') {
      const push = msg.body as PushNotification;
      this.cb.onPush?.(push);
      for (const fn of this.pushListeners) {
        try {
          fn(push);
        } catch {
          // Isolate subscriber errors.
        }
      }
    }
    this.cb.onFrame(msg);
  }

  sendLO(op: number, txn: number, body: unknown): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.ws.send(JSON.stringify({ type: 'lo', op, txn, body }));
    return true;
  }

  /**
   * Sends a Cherry :10123 AvatarChat command (op=0x0A) via the bridge and resolves
   * with the matching op=0x1A reply envelope for the same txn.
   */
  sendChatCmd<T = Record<string, unknown>>(
    command: number,
    payload: Record<string, unknown>,
    timeoutMs = 10_000,
  ): Promise<ChatReplyEnvelope<T>> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('Live chat session is not connected yet.'));
    }
    const txn = this.nextTxn++;
    return new Promise<ChatReplyEnvelope<T>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(txn);
        reject(new Error(`Chat command ${command} timed out.`));
      }, timeoutMs);
      this.pending.set(txn, {
        resolve: resolve as (r: ChatReplyEnvelope<Record<string, unknown>>) => void,
        reject,
        timer,
      });
      this.ws!.send(JSON.stringify({ type: 'chat_req', txn, command, payload }));
    });
  }

  disconnect(): void {
    this.closedByUser = true;
    this.rejectAllPending(new Error('Disconnected'));
    if (this.ws) {
      try {
        this.ws.close(1000, 'client disconnect');
      } catch {
        // Ignore close errors.
      }
      this.ws = null;
    }
    this.setState('disconnected');
  }

  private setState(next: SessionSocketState, detail?: string): void {
    this.state = next;
    this.cb.onState(next, detail);
  }

  private rejectAllPending(err: Error): void {
    for (const [, call] of this.pending) {
      clearTimeout(call.timer);
      call.reject(err);
    }
    this.pending.clear();
  }
}
