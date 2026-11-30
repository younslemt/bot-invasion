/**
 * Browser side of the online protocol: one WebSocket to the authoritative
 * server, automatic reconnection (same seat, via a per-tab token), ping/RTT.
 */
import { PROTOCOL_VERSION, WS_PATH, type ClientMsg, type ServerMsg, type WireSnapshot } from '../net/protocol.ts';

export type NetStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

export interface NetHandlers {
  status?: (s: NetStatus) => void;
  message?: (m: ServerMsg) => void;
  snapshot?: (s: WireSnapshot) => void;
}

const TOKEN_KEY = 'botinvasion.netToken';

function loadToken(): string | undefined {
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function saveToken(t: string): void {
  try {
    sessionStorage.setItem(TOKEN_KEY, t);
  } catch {
    /* ignore */
  }
}

/** Default server: the origin that served the page (if it is an http(s) game server). */
export function defaultServerUrl(): string | null {
  const q = new URLSearchParams(location.search).get('server');
  if (q) return normaliseServer(q);
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return null;
  if (/claude\.ai|claudeusercontent|anthropic/.test(location.host)) return null;
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${WS_PATH}`;
}

export function normaliseServer(input: string): string {
  let s = input.trim();
  if (!/^wss?:\/\//.test(s)) s = s.replace(/^https?:\/\//, (m) => (m === 'https://' ? 'wss://' : 'ws://'));
  if (!/^wss?:\/\//.test(s)) s = `ws://${s}`;
  if (!/\/ws$/.test(s)) s = s.replace(/\/$/, '') + WS_PATH;
  return s;
}

export class NetClient {
  private ws: WebSocket | null = null;
  private wanted = false;
  private retry = 0;
  private retryTimer = 0;
  private pingTimer = 0;
  token: string | undefined = loadToken();
  status: NetStatus = 'closed';
  rtt = 0;
  handlers: NetHandlers = {};

  constructor(
    readonly url: string,
    public name: string,
  ) {}

  connect(): void {
    this.wanted = true;
    this.open();
  }

  private setStatus(s: NetStatus): void {
    this.status = s;
    this.handlers.status?.(s);
  }

  private open(): void {
    this.setStatus(this.retry ? 'reconnecting' : 'connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.setStatus('open');
      this.send({ t: 'hello', v: PROTOCOL_VERSION, name: this.name, token: this.token });
      clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => this.send({ t: 'ping', c: performance.now() }), 2000);
    };
    ws.onmessage = (ev) => {
      let m: ServerMsg;
      try {
        m = JSON.parse(String(ev.data)) as ServerMsg;
      } catch {
        return;
      }
      if (m.t === 'welcome') {
        this.token = m.token;
        saveToken(m.token);
      } else if (m.t === 'pong') this.rtt = performance.now() - m.c;
      if (m.t === 's') this.handlers.snapshot?.(m);
      else this.handlers.message?.(m);
    };
    ws.onclose = (ev) => {
      clearInterval(this.pingTimer);
      this.ws = null;
      if (ev.code === 4000 || ev.code === 4001) this.wanted = false;
      if (this.wanted) this.scheduleRetry();
      else this.setStatus('closed');
    };
    ws.onerror = () => undefined;
  }

  private scheduleRetry(): void {
    this.setStatus('reconnecting');
    const delay = Math.min(8000, 500 * 2 ** this.retry++);
    clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => this.wanted && this.open(), delay);
  }

  send(msg: ClientMsg): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  close(): void {
    this.wanted = false;
    clearTimeout(this.retryTimer);
    clearInterval(this.pingTimer);
    this.ws?.close(1000, 'bye');
    this.ws = null;
    this.setStatus('closed');
  }
}
