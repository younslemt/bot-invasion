/**
 * BOT INVASION authoritative game server.
 *
 *  - HTTP: serves the game client (single HTML file) and /health.
 *  - WebSocket (/ws): lobby (quick match, private rooms with a 4-letter
 *    code), match rooms ticking at 30 Hz, snapshots at 15 Hz.
 *  - Security: protocol version check, payload size cap, strict message
 *    validation, per-connection token-bucket rate limiting, per-IP
 *    connection cap, stale/replayed input rejection; all gameplay rules are
 *    enforced by the simulation itself.
 *  - Resilience: reconnect tokens, AI substitution while a player is away,
 *    heartbeat to drop dead sockets, idle room cleanup.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { isFiniteNumber } from '../shared/math.ts';
import { PROTOCOL_VERSION, sanitizeName, WS_PATH, type ClientMsg, type ErrorCode, type ServerMsg } from '../net/protocol.ts';
import { makeCode, Room, type Conn, type Member, type RoomOptions } from './room.ts';
import { CONFIG } from '../shared/config.ts';
import { MetricsStore, validEvent } from '../shared/analytics.ts';
import { appendFile } from 'node:fs';

export interface ServerOptions {
  port: number;
  host?: string;
  /** Path of the built client (dist/index.html); omit to serve a placeholder. */
  clientHtml?: string;
  room?: Partial<RoomOptions>;
  maxConnections?: number;
  maxPerIp?: number;
  maxRooms?: number;
  /** Behind a reverse proxy (Caddy/nginx): take the client IP from X-Forwarded-For. Off by default (spoofable otherwise). */
  trustProxy?: boolean;
  log?: (msg: string) => void;
}

export interface RunningServer {
  port: number;
  close(): Promise<void>;
  rooms: Map<string, Room>;
  stats(): { rooms: number; playing: number; connections: number };
}

interface Session {
  ws: WebSocket;
  ip: string;
  member: Member | null;
  room: Room | null;
  tokens: number;
  lastRefill: number;
  dropped: number;
  strikes: number;
  alive: boolean;
  conn: Conn;
  replaySent?: string;
}

const RATE = { capacity: 90, perSec: 75, lobbyCost: 5, dropKick: 400, strikeKick: 25 };

function num(v: unknown, lim = 1): number | null {
  if (!isFiniteNumber(v)) return null;
  return Math.max(-lim, Math.min(lim, v));
}

/** Strict validation of every client message. Returns null when malformed. */
export function parseClientMsg(raw: string): ClientMsg | null {
  let o: unknown;
  try {
    o = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof o !== 'object' || o === null || Array.isArray(o)) return null;
  const m = o as Record<string, unknown>;
  switch (m.t) {
    case 'i': {
      const s = m.s;
      const mx = num(m.mx);
      const my = num(m.my);
      const ax = num(m.ax);
      const ay = num(m.ay);
      if (!Number.isInteger(s) || (s as number) < 0 || mx === null || my === null || ax === null || ay === null) return null;
      if (!Number.isInteger(m.b) || (m.b as number) < 0 || (m.b as number) > 15) return null;
      return { t: 'i', s: s as number, mx, my, ax, ay, b: m.b as number };
    }
    case 'hello':
      if (!Number.isInteger(m.v)) return null;
      if (m.token !== undefined && (typeof m.token !== 'string' || !/^[a-f0-9]{32}$/.test(m.token))) return null;
      return { t: 'hello', v: m.v as number, name: sanitizeName(m.name), token: m.token as string | undefined };
    case 'join':
      if (typeof m.code !== 'string' || !/^[A-Za-z0-9]{4}$/.test(m.code)) return null;
      return { t: 'join', code: m.code.toUpperCase() };
    case 'create': {
      if (m.cap === undefined) return { t: 'create' };
      if (!Number.isInteger(m.cap) || (m.cap as number) < 2 || (m.cap as number) > CONFIG.match.maxPlayers) return null;
      return { t: 'create', cap: m.cap as number };
    }
    case 'quick':
    case 'start':
    case 'leave':
    case 'rematch':
    case 'replay':
      return { t: m.t };
    case 'ping':
      return isFiniteNumber(m.c) ? { t: 'ping', c: m.c } : null;
    default:
      return null;
  }
}

export function startServer(opts: ServerOptions): Promise<RunningServer> {
  const log = opts.log ?? ((s: string) => console.log(`[${new Date().toISOString()}] ${s}`));
  const roomOpts: RoomOptions = {
    capacity: CONFIG.match.playerCount,
    quickWaitMs: 20_000,
    fullStartMs: 3_000,
    durationSec: CONFIG.match.durationSec,
    countdownSec: CONFIG.match.countdownSec,
    snapshotEvery: 2,
    linger: 60_000,
    ...opts.room,
  };
  const maxConn = opts.maxConnections ?? 500;
  const maxPerIp = opts.maxPerIp ?? 8;
  const maxRooms = opts.maxRooms ?? 100;
  let html = '<!DOCTYPE html><title>BOT INVASION server</title><p>Client not built. Run <code>npm run build</code>.</p>';
  if (opts.clientHtml) {
    try {
      html = readFileSync(opts.clientHtml, 'utf8');
    } catch {
      log(`client file not found: ${opts.clientHtml}`);
    }
  }
  const rooms = new Map<string, Room>();
  const byToken = new Map<string, { member: Member; room: Room | null }>();
  const sessions = new Set<Session>();
  const perIp = new Map<string, number>();
  const started = Date.now();
  const metrics = new MetricsStore();
  const analyticsFile = process.env.ANALYTICS_FILE;

  const http: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = (req.url ?? '/').split('?')[0];
    const headers = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' };
    if (req.method === 'POST' && url === '/a') {
      // Anonymous analytics beacon: JSON array, 16 KB max, whitelisted events only.
      let body = '';
      let tooBig = false;
      req.on('data', (c: Buffer) => {
        body += c.toString();
        if (body.length > 16_384) {
          tooBig = true;
          req.destroy();
        }
      });
      req.on('end', () => {
        if (tooBig) return;
        let n = 0;
        try {
          const arr = JSON.parse(body) as unknown;
          if (Array.isArray(arr)) {
            for (const e of arr.slice(0, 50)) {
              if (!validEvent(e)) continue;
              metrics.ingest(e);
              n++;
              if (analyticsFile) appendFile(analyticsFile, JSON.stringify(e) + '\n', () => undefined);
            }
          }
        } catch {
          /* ignore malformed beacons */
        }
        res.writeHead(204, headers).end();
        void n;
      });
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, headers).end();
      return;
    }
    if (url === '/' || url === '/index.html') {
      res.writeHead(200, { ...headers, 'content-type': 'text/html; charset=utf-8' }).end(html);
    } else if (url === '/metrics' && (!process.env.METRICS_KEY || (req.url ?? '').includes(`key=${process.env.METRICS_KEY}`))) {
      res.writeHead(200, { ...headers, 'content-type': 'application/json' }).end(JSON.stringify(metrics.summary()));
    } else if (url === '/health') {
      const s = stats();
      res.writeHead(200, { ...headers, 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, version: PROTOCOL_VERSION, uptimeSec: Math.round((Date.now() - started) / 1000), ...s }));
    } else res.writeHead(404, headers).end('not found');
  });

  const wss = new WebSocketServer({ server: http, path: WS_PATH, maxPayload: 1024, perMessageDeflate: { threshold: 512, zlibDeflateOptions: { level: 3 } } });

  function stats(): { rooms: number; playing: number; connections: number } {
    let playing = 0;
    for (const r of rooms.values()) if (r.state === 'playing') playing++;
    return { rooms: rooms.size, playing, connections: sessions.size };
  }

  const error = (s: Session, code: ErrorCode, msg: string): void => s.conn.send({ t: 'error', code, msg });

  function leaveCurrent(s: Session, now: number): void {
    if (!s.member || !s.room) return;
    const room = s.room;
    if (room.state === 'lobby') {
      room.leaveLobby(s.member, now);
      byToken.set(s.member.token, { member: s.member, room: null });
    } else room.disconnect(s.member, now);
    s.room = null;
  }

  function enter(s: Session, room: Room, now: number): void {
    s.room = room;
    room.join(s.member!, now);
    byToken.set(s.member!.token, { member: s.member!, room });
  }

  function handle(s: Session, msg: ClientMsg, now: number): void {
    if (msg.t === 'hello') {
      if (msg.v !== PROTOCOL_VERSION) {
        error(s, 'version', `protocol ${PROTOCOL_VERSION} required`);
        s.ws.close(4000, 'version');
        return;
      }
      if (s.member) return;
      const known = msg.token ? byToken.get(msg.token) : undefined;
      if (known) {
        // Reconnect: take over the existing seat (the old socket, if any, is dropped).
        const old = [...sessions].find((o) => o !== s && o.member === known.member);
        if (old) {
          old.member = null;
          old.room = null;
          old.ws.close(4001, 'replaced');
        }
        s.member = known.member;
        s.member.conn = s.conn;
        s.room = known.room;
        s.conn.send({ t: 'welcome', token: s.member.token, name: s.member.name, resumed: !!known.room });
        if (known.room) {
          s.member.conn = null;
          known.room.resume(s.member, s.conn, now);
        }
        log(`resume ${s.member.name} room=${known.room?.code ?? '-'}`);
        return;
      }
      const token = randomBytes(16).toString('hex');
      s.member = { token, name: msg.name, conn: s.conn, playerId: -1, host: false, lastSeq: -1, held: 0, latch: 0, mx: 0, my: 0, ax: 0, ay: 0, disconnectedAt: 0 };
      byToken.set(token, { member: s.member, room: null });
      s.conn.send({ t: 'welcome', token, name: msg.name, resumed: false });
      return;
    }
    if (!s.member) {
      error(s, 'bad_message', 'hello first');
      return;
    }
    switch (msg.t) {
      case 'i':
        if (s.room) s.room.input(s.member, msg);
        return;
      case 'ping':
        s.conn.send({ t: 'pong', c: msg.c, k: s.room?.world?.tick ?? 0 });
        return;
      case 'quick': {
        if (s.room && s.room.state !== 'ended') return error(s, 'already_in_room', 'leave first');
        let room = [...rooms.values()].find((r) => !r.isPrivate && r.canJoin());
        if (!room) {
          if (rooms.size >= maxRooms) return error(s, 'server_full', 'too many rooms');
          room = new Room(makeCode(new Set(rooms.keys())), false, roomOpts, now);
          rooms.set(room.code, room);
          log(`room ${room.code} (quick) created`);
        }
        enter(s, room, now);
        return;
      }
      case 'create': {
        if (s.room && s.room.state !== 'ended') return error(s, 'already_in_room', 'leave first');
        if (rooms.size >= maxRooms) return error(s, 'server_full', 'too many rooms');
        const room = new Room(makeCode(new Set(rooms.keys())), true, { ...roomOpts, capacity: msg.cap ?? roomOpts.capacity }, now);
        rooms.set(room.code, room);
        log(`room ${room.code} (private, ${room.opts.capacity} seats) created by ${s.member.name}`);
        enter(s, room, now);
        return;
      }
      case 'rematch': {
        const old = s.room;
        if (!old || old.state !== 'ended') return error(s, 'not_in_room', 'no finished match');
        let room = old.rematchCode ? rooms.get(old.rematchCode) : undefined;
        if (!room || !room.canJoin()) {
          if (rooms.size >= maxRooms) return error(s, 'server_full', 'too many rooms');
          room = new Room(makeCode(new Set(rooms.keys())), true, { ...roomOpts, capacity: old.opts.capacity }, now);
          rooms.set(room.code, room);
          old.rematchCode = room.code;
          for (const m of old.members) if (m !== s.member && m.conn) m.conn.send({ t: 'rematch', code: room.code, from: s.member.name });
          log(`rematch ${old.code} → ${room.code}`);
        }
        enter(s, room, now);
        return;
      }
      case 'replay': {
        const room = s.room;
        if (!room || room.state !== 'ended' || !room.replay) return error(s, 'not_in_room', 'no finished match');
        if (s.replaySent === room.code) return;
        s.replaySent = room.code;
        s.conn.send({ t: 'replay', data: room.replay });
        return;
      }
      case 'join': {
        if (s.room && s.room.state !== 'ended') return error(s, 'already_in_room', 'leave first');
        const room = rooms.get(msg.code);
        if (!room) return error(s, 'room_not_found', 'unknown code');
        if (!room.canJoin()) return error(s, 'room_full', 'room full or already started');
        enter(s, room, now);
        return;
      }
      case 'start':
        if (!s.room) return error(s, 'not_in_room', 'not in a room');
        if (!s.room.hostStart(s.member, now)) error(s, 'not_host', 'only the host can start');
        return;
      case 'leave':
        leaveCurrent(s, now);
        return;
    }
  }

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const fwd = opts.trustProxy ? req.headers['x-forwarded-for']?.toString().split(',')[0] : undefined;
    const ip = (fwd ?? req.socket.remoteAddress ?? '?').trim();
    if (sessions.size >= maxConn || (perIp.get(ip) ?? 0) >= maxPerIp) {
      ws.close(1013, 'busy');
      return;
    }
    perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
    const s: Session = {
      ws,
      ip,
      member: null,
      room: null,
      tokens: RATE.capacity,
      lastRefill: Date.now(),
      dropped: 0,
      strikes: 0,
      alive: true,
      conn: {
        send: (msg: ServerMsg) => {
          if (ws.readyState === 1) ws.send(JSON.stringify(msg));
        },
        close: (code: number, reason: string) => ws.close(code, reason),
      },
    };
    sessions.add(s);
    ws.on('pong', () => {
      s.alive = true;
    });
    ws.on('message', (data: Buffer) => {
      const now = Date.now();
      s.tokens = Math.min(RATE.capacity, s.tokens + ((now - s.lastRefill) / 1000) * RATE.perSec);
      s.lastRefill = now;
      const msg = parseClientMsg(data.toString());
      if (!msg) {
        if (++s.strikes > RATE.strikeKick) ws.close(1008, 'protocol violations');
        else error(s, 'bad_message', 'malformed message');
        return;
      }
      const cost = msg.t === 'i' || msg.t === 'ping' ? 1 : RATE.lobbyCost;
      if (s.tokens < cost) {
        if (++s.dropped > RATE.dropKick) ws.close(1008, 'rate limit');
        else if (s.dropped % 50 === 1) error(s, 'rate_limit', 'slow down');
        return;
      }
      s.tokens -= cost;
      handle(s, msg, now);
    });
    ws.on('close', () => {
      sessions.delete(s);
      perIp.set(ip, Math.max(0, (perIp.get(ip) ?? 1) - 1));
      if (s.member && s.room) {
        const name = s.member.name;
        const lobby = s.room.state === 'lobby';
        s.room.disconnect(s.member, Date.now());
        if (lobby) byToken.set(s.member.token, { member: s.member, room: null });
        log(`disconnect ${name} room=${s.room.code} (AI takes over if in match)`);
      } else if (s.member && s.member.conn === s.conn) s.member.conn = null;
    });
    ws.on('error', () => undefined);
  });

  // Game loop: rooms tick on their own accumulators; ~200 Hz polling keeps jitter low.
  const loop = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms) {
      room.update(now);
      if (room.isDead(now)) {
        rooms.delete(code);
        for (const m of room.members) if (byToken.get(m.token)?.room === room) byToken.delete(m.token);
        log(`room ${code} closed`);
      }
    }
  }, 5);
  const heartbeat = setInterval(() => {
    for (const s of sessions) {
      if (!s.alive) {
        s.ws.terminate();
        continue;
      }
      s.alive = false;
      s.ws.ping();
    }
  }, 10_000);

  return new Promise((resolve) => {
    http.listen(opts.port, opts.host ?? '0.0.0.0', () => {
      const addr = http.address();
      const port = typeof addr === 'object' && addr ? addr.port : opts.port;
      log(`BOT INVASION server listening on :${port} (ws path ${WS_PATH})`);
      resolve({
        port,
        rooms,
        stats,
        close: () =>
          new Promise<void>((done) => {
            clearInterval(loop);
            clearInterval(heartbeat);
            for (const s of sessions) s.ws.terminate();
            wss.close(() => http.close(() => done()));
          }),
      });
    });
  });
}
