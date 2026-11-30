/**
 * Browser side of the online protocol: one WebSocket to the authoritative
 * server, automatic reconnection (same seat, via a per-tab token), ping/RTT.
 */
import { PROTOCOL_VERSION, WS_PATH, type ClientMsg, type ServerMsg, type WireSnapshot } from '../net/protocol.ts';

/** busy = server at capacity · unavailable = several failed attempts in a row · refused = blocked (origin / abuse). */
export type NetStatus = 'connecting' | 'open' | 'reconnecting' | 'busy' | 'unavailable' | 'refused' | 'closed';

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

declare const __SERVER_URL__: string;

/**
 * Default server: the origin that served the page (wss:// automatically when the page is https://),
 * else the build-time BOT_SERVER_URL (packaged apps). Never a hard-coded host.
 */
export function defaultServerUrl(): string | null {
  const q = new URLSearchParams(location.search).get('server');
  if (q) return normaliseServer(q);
  if ((location.protocol === 'http:' || location.protocol === 'https:') && !/claude\.ai|claudeusercontent|anthropic/.test(location.host)) {
    return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${WS_PATH}`;
  }
  const built = typeof __SERVER_URL__ === 'string' ? __SERVER_URL__ : '';
  return built ? normaliseServer(built) : null;
}

/** True when the page itself is served by a game server (same-origin multiplayer). */
export function sameOriginServer(): boolean {
  return (location.protocol === 'http:' || location.protocol === 'https:') && !/claude\.ai|claudeusercontent|anthropic/.test(location.host) && !new URLSearchParams(location.search).get('server');
}

export function normaliseServer(input: string): string {
  let s = input.trim();
  if (!/^wss?:\/\//.test(s)) s = s.replace(/^https?:\/\//, (m) => (m === 'https://' ? 'wss://' : 'ws://'));
  if (!/^wss?:\/\//.test(s)) s = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${s}`;
  if (!/\/ws$/.test(s)) s = s.replace(/\/$/, '') + WS_PATH;
  return s;
}

export class NetClient {
  private ws: WebSocket | null = null;
  private wanted = false;
  private retry = 0;
  private retryTimer = 0;
  private pingTimer = 0;
  private failures = 0;
  private opened = false;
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
    this.opened = false;
    ws.onopen = () => {
      this.opened = true;
      this.failures = 0;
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
      if (ev.code === 1008) {
        // Refused by policy (origin / abuse): retrying would not help.
        this.wanted = false;
        this.setStatus('refused');
        return;
      }
      if (!this.wanted) {
        this.setStatus('closed');
        return;
      }
      if (ev.code === 1013) {
        // Server at capacity: tell the player, retry calmly.
        this.setStatus('busy');
        this.scheduleRetry(10_000);
        return;
      }
      if (!this.opened && ++this.failures >= 3) {
        this.setStatus('unavailable');
        this.scheduleRetry(15_000);
        return;
      }
      this.scheduleRetry();
    };
    ws.onerror = () => undefined;
  }

  private scheduleRetry(fixedDelay?: number): void {
    if (fixedDelay === undefined) this.setStatus('reconnecting');
    const delay = fixedDelay ?? Math.min(8000, 500 * 2 ** this.retry++);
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
