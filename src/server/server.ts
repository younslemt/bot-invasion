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
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, existsSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { isFiniteNumber } from '../shared/math.ts';
import { PROTOCOL_VERSION, sanitizeName, WS_PATH, type ClientMsg, type ErrorCode, type ServerMsg } from '../net/protocol.ts';
import { isDifficulty, PUBLIC_DIFFICULTY } from '../ai/difficulty.ts';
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
  /** Behind a trusted reverse proxy (Railway, Caddy): client IP from X-Real-IP / X-Forwarded-For. Off by default (spoofable otherwise). */
  trustProxy?: boolean;
  /** Extra allowed WebSocket Origins; the page's own host is always allowed. */
  allowedOrigins?: string[];
  /** Protects /metrics and /admin; unset → those endpoints answer 404. */
  metricsKey?: string | null;
  roomCreatePerMin?: number;
  lobbyMaxMs?: number;
  analyticsFile?: string | null;
  analyticsRetentionDays?: number;
  analyticsMaxBytes?: number;
  beaconPerMin?: number;
  /** Directory with the PWA/legal static files (manifest, sw.js, icons, privacy/terms pages). */
  staticDir?: string;
  release?: string;
  log?: (msg: string) => void;
}

/** Operational counters (no personal data), exposed on the protected /admin report. */
export interface ServerCounters {
  connections: number;
  rejectedBusy: number;
  rejectedPerIp: number;
  rejectedOrigin: number;
  protocolErrors: number;
  rateLimited: number;
  serverErrors: number;
  roomsCreated: number;
  roomLimitHits: number;
  matchesStarted: number;
  matchesCompleted: number;
  lobbiesExpired: number;
  /** Game-loop health: worst and average time of one loop pass (ms) and timer lag. */
  loopMaxMs: number;
  loopAvgMs: number;
  lagMaxMs: number;
}

/** Whitelisted static files (no path traversal possible). */
const STATIC: Record<string, string> = {
  '/manifest.webmanifest': 'application/manifest+json',
  '/sw.js': 'text/javascript; charset=utf-8',
  '/icon-192.png': 'image/png',
  '/icon-512.png': 'image/png',
  '/icon-maskable-512.png': 'image/png',
  '/apple-touch-icon.png': 'image/png',
  '/favicon.png': 'image/png',
  '/privacy.html': 'text/html; charset=utf-8',
  '/terms.html': 'text/html; charset=utf-8',
};

function safeEqual(a: string, b: string): boolean {
  const x = createHash('sha256').update(a).digest();
  const y = createHash('sha256').update(b).digest();
  return timingSafeEqual(x, y);
}

/** CSP hashes of the inline scripts of the single-file client. */
function scriptHashes(html: string): string[] {
  const out: string[] = [];
  const rx = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  for (let m = rx.exec(html); m; m = rx.exec(html)) out.push(`'sha256-${createHash('sha256').update(m[1]!).digest('base64')}'`);
  return out;
}

export interface RunningServer {
  port: number;
  close(): Promise<void>;
  rooms: Map<string, Room>;
  stats(): { rooms: number; playing: number; connections: number };
  counters: ServerCounters;
  /** Graceful stop (deploy/restart): tell every client, then close. */
  shutdown(): Promise<void>;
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
      if (!Number.isInteger(m.b) || (m.b as number) < 0 || (m.b as number) > 127) return null;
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
      if (m.difficulty !== undefined && !isDifficulty(m.difficulty)) return null;
      if (m.cap !== undefined && (!Number.isInteger(m.cap) || (m.cap as number) < 2 || (m.cap as number) > CONFIG.match.maxPlayers)) return null;
      return { t: 'create', ...(m.cap !== undefined ? { cap: m.cap as number } : {}), ...(isDifficulty(m.difficulty) ? { difficulty: m.difficulty } : {}) };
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

const escHtml = (v: unknown): string => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Minimal, dependency-free admin report (served only with the METRICS_KEY). */
function adminHtml(r: { generatedAt: string; release: string; server: object; product: Record<string, number | null>; days: { day: string; active: number; new: number; matches: number }[] }): string {
  const fmt = (v: unknown): string => (v === null || v === undefined ? '—' : typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(2)) : typeof v === 'object' ? escHtml(JSON.stringify(v)) : escHtml(v));
  const table = (o: Record<string, unknown>): string => `<table>${Object.entries(o).map(([k, v]) => `<tr><th>${escHtml(k)}</th><td>${fmt(v)}</td></tr>`).join('')}</table>`;
  const max = Math.max(1, ...r.days.map((d) => d.active));
  const bars = r.days.map((d) => `<tr><th>${d.day}</th><td><span style="display:inline-block;height:10px;width:${Math.round((d.active / max) * 200)}px;background:#35e8ff"></span> ${d.active}</td><td>${d.new}</td><td>${d.matches}</td></tr>`).join('');
  return `<!DOCTYPE html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>BOT INVASION — admin</title>
<style>body{font:14px system-ui;background:#05070e;color:#eaf2ff;margin:16px}h1{font-size:18px}h2{font-size:15px;margin-top:20px;color:#8fa3c7}table{border-collapse:collapse}th,td{text-align:left;padding:3px 10px;border-bottom:1px solid #1d2a44}th{color:#8fa3c7;font-weight:600}</style>
<h1>BOT INVASION — rapport bêta</h1><p>${escHtml(r.generatedAt)} · release ${escHtml(r.release)}</p>
<h2>Produit (événements des joueurs ayant accepté les statistiques)</h2>${table(r.product)}
<h2>14 derniers jours</h2><table><tr><th>jour</th><th>joueurs actifs</th><th>nouveaux</th><th>matchs finis</th></tr>${bars}</table>
<h2>Serveur</h2>${table(r.server as Record<string, unknown>)}</html>`;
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
    difficulty: PUBLIC_DIFFICULTY,
    ...opts.room,
  };
  const maxConn = opts.maxConnections ?? 200;
  const maxPerIp = opts.maxPerIp ?? 8;
  const maxRooms = opts.maxRooms ?? 16;
  const roomCreatePerMin = opts.roomCreatePerMin ?? 6;
  const lobbyMaxMs = opts.lobbyMaxMs ?? 15 * 60_000;
  const metricsKey = opts.metricsKey ?? null;
  const allowedOrigins = new Set((opts.allowedOrigins ?? []).map((o) => o.toLowerCase()));
  const counters: ServerCounters = { connections: 0, rejectedBusy: 0, rejectedPerIp: 0, rejectedOrigin: 0, protocolErrors: 0, rateLimited: 0, serverErrors: 0, roomsCreated: 0, roomLimitHits: 0, matchesStarted: 0, matchesCompleted: 0, lobbiesExpired: 0, loopMaxMs: 0, loopAvgMs: 0, lagMaxMs: 0 };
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
  const analyticsFile = opts.analyticsFile ?? null;
  const retentionMs = (opts.analyticsRetentionDays ?? 90) * 86_400_000;
  const analyticsMaxBytes = opts.analyticsMaxBytes ?? 200 * 1024 * 1024;
  const beaconPerMin = opts.beaconPerMin ?? 30;
  const beaconHits = new Map<string, { n: number; since: number }>();
  const createHits = new Map<string, number[]>();
  let analyticsBytes = 0;
  let analyticsWritable = !!analyticsFile;

  /** Load persisted events (metrics survive restarts) and drop those past the retention period. */
  function loadAnalytics(): void {
    if (!analyticsFile || !existsSync(analyticsFile)) return;
    try {
      const cutoff = Date.now() - retentionMs;
      const lines = readFileSync(analyticsFile, 'utf8').split('\n');
      const kept: string[] = [];
      for (const line of lines) {
        if (!line) continue;
        try {
          const e = JSON.parse(line) as unknown;
          if (validEvent(e) && e.t >= cutoff) {
            metrics.ingest(e);
            kept.push(line);
          }
        } catch {
          /* skip corrupt line */
        }
      }
      if (kept.length !== lines.filter(Boolean).length) writeFileSync(analyticsFile, kept.length ? kept.join('\n') + '\n' : '');
      analyticsBytes = statSync(analyticsFile).size;
      log(`analytics: ${kept.length} events loaded (retention ${Math.round(retentionMs / 86_400_000)} days)`);
    } catch (e) {
      analyticsWritable = false;
      log(`analytics file unavailable (${(e as Error).message}); continuing with in-memory metrics only`);
    }
  }
  loadAnalytics();

  const files = new Map<string, Buffer>();
  if (opts.staticDir) {
    for (const name of Object.keys(STATIC)) {
      const f = join(opts.staticDir, name);
      if (existsSync(f)) files.set(name, readFileSync(f));
    }
  }
  const scriptSrc = scriptHashes(html).join(' ');

  function clientIp(req: IncomingMessage): string {
    if (opts.trustProxy) {
      const real = req.headers['x-real-ip']?.toString().trim();
      if (real) return real;
      const fwd = req.headers['x-forwarded-for']?.toString().split(',')[0]?.trim();
      if (fwd) return fwd;
    }
    return req.socket.remoteAddress ?? '?';
  }

  function authorized(req: IncomingMessage, query: URLSearchParams): boolean {
    if (!metricsKey) return false;
    const h = req.headers.authorization?.toString() ?? '';
    const given = h.startsWith('Bearer ') ? h.slice(7) : (query.get('key') ?? '');
    return given.length > 0 && safeEqual(given, metricsKey);
  }

  const http: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    try {
      handleHttp(req, res);
    } catch (e) {
      counters.serverErrors++;
      log(`http error: ${(e as Error).message}`);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' }).end('error');
    }
  });

  function handleHttp(req: IncomingMessage, res: ServerResponse): void {
    const [path, qs] = (req.url ?? '/').split('?') as [string, string | undefined];
    const query = new URLSearchParams(qs ?? '');
    const https = req.headers['x-forwarded-proto'] === 'https';
    const headers: Record<string, string> = {
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'cache-control': 'no-store',
      'cross-origin-opener-policy': 'same-origin',
      'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    };
    if (https) headers['strict-transport-security'] = 'max-age=31536000';
    if (req.method === 'POST' && path === '/a') {
      handleBeacon(req, res, headers);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, headers).end();
      return;
    }
    if (path === '/' || path === '/index.html') {
      res
        .writeHead(200, {
          ...headers,
          'content-type': 'text/html; charset=utf-8',
          'x-frame-options': 'SAMEORIGIN',
          'content-security-policy': [
            "default-src 'self'",
            `script-src 'self' ${scriptSrc}`,
            "style-src 'self' 'unsafe-inline'",
            "img-src 'self' data: blob:",
            "media-src 'self' blob:",
            "connect-src 'self'",
            "worker-src 'self'",
            "manifest-src 'self'",
            "frame-ancestors 'self'",
            "base-uri 'none'",
            "form-action 'none'",
            "object-src 'none'",
          ].join('; '),
        })
        .end(req.method === 'HEAD' ? undefined : html);
      return;
    }
    const type = STATIC[path];
    const file = type ? files.get(path) : undefined;
    if (type && file) {
      const cache = path === '/sw.js' || path.endsWith('.html') || path.endsWith('.webmanifest') ? 'no-cache' : 'public, max-age=86400';
      res.writeHead(200, { ...headers, 'content-type': type, 'cache-control': cache }).end(req.method === 'HEAD' ? undefined : file);
      return;
    }
    if (path === '/health') {
      res.writeHead(200, { ...headers, 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, version: PROTOCOL_VERSION, release: opts.release ?? 'dev', uptimeSec: Math.round((Date.now() - started) / 1000) }));
      return;
    }
    if ((path === '/metrics' || path === '/admin' || path === '/admin.json') && authorized(req, query)) {
      const report = adminReport();
      if (path === '/admin') res.writeHead(200, { ...headers, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" }).end(adminHtml(report));
      else res.writeHead(200, { ...headers, 'content-type': 'application/json' }).end(JSON.stringify(path === '/metrics' ? report.product : report));
      return;
    }
    res.writeHead(404, { ...headers, 'content-type': 'text/plain' }).end('not found');
  }

  function handleBeacon(req: IncomingMessage, res: ServerResponse, headers: Record<string, string>): void {
    const ip = clientIp(req);
    const now = Date.now();
    const hit = beaconHits.get(ip);
    if (!hit || now - hit.since > 60_000) beaconHits.set(ip, { n: 1, since: now });
    else if (++hit.n > beaconPerMin) {
      req.resume();
      res.writeHead(429, headers).end();
      return;
    }
    let body = '';
    let tooBig = false;
    req.on('data', (c: Buffer) => {
      if (tooBig) return;
      body += c.toString();
      if (body.length > 16_384) {
        tooBig = true;
        res.writeHead(413, headers).end();
        req.destroy();
      }
    });
    req.on('end', () => {
      if (tooBig) return;
      try {
        const arr = JSON.parse(body) as unknown;
        if (Array.isArray(arr)) {
          const lines: string[] = [];
          for (const e of arr.slice(0, 50)) {
            if (!validEvent(e)) continue;
            // Server receive time (client clocks are not trusted); no IP is stored.
            const ev = { n: e.n, t: Date.now(), i: e.i, s: e.s, ...(e.p ? { p: e.p } : {}) };
            metrics.ingest(ev);
            lines.push(JSON.stringify(ev));
          }
          if (analyticsFile && analyticsWritable && lines.length && analyticsBytes < analyticsMaxBytes) {
            const chunk = lines.join('\n') + '\n';
            analyticsBytes += chunk.length;
            appendFile(analyticsFile, chunk, (err) => {
              if (err && analyticsWritable) {
                analyticsWritable = false;
                log(`analytics append failed (${err.message}); continuing in memory only`);
              }
            });
          }
        }
      } catch {
        /* ignore malformed beacons */
      }
      if (!res.headersSent) res.writeHead(204, headers).end();
    });
    req.on('error', () => undefined);
  }

  function adminReport(): { generatedAt: string; release: string; server: ReturnType<typeof stats> & ServerCounters & { uptimeSec: number; rssMb: number; heapMb: number; limits: Record<string, number> }; product: Record<string, number | null>; days: ReturnType<MetricsStore['series']> } {
    const mem = process.memoryUsage();
    return {
      generatedAt: new Date().toISOString(),
      release: opts.release ?? 'dev',
      server: {
        ...stats(),
        ...counters,
        uptimeSec: Math.round((Date.now() - started) / 1000),
        rssMb: Math.round(mem.rss / 1e6),
        heapMb: Math.round(mem.heapUsed / 1e6),
        limits: { maxConnections: maxConn, maxPerIp, maxRooms, roomCreatePerMin, lobbyMaxMin: Math.round(lobbyMaxMs / 60_000) },
      },
      product: metrics.summary(),
      days: metrics.series(14),
    };
  }

  const wss = new WebSocketServer({ server: http, path: WS_PATH, maxPayload: 1024, perMessageDeflate: { threshold: 512, zlibDeflateOptions: { level: 3 } } });
  wss.on('error', (e: unknown) => log(`websocket server error: ${(e as Error).message}`));
  http.on('clientError', (_e: Error, socket: { destroy(): void }) => socket.destroy());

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

  /** Per-IP room creation budget (private rooms + rematches) and the global room cap. */
  function canCreateRoom(s: Session, now: number): boolean {
    if (rooms.size >= maxRooms) {
      counters.roomLimitHits++;
      error(s, 'server_full', 'server busy');
      return false;
    }
    const hits = (createHits.get(s.ip) ?? []).filter((t) => now - t < 60_000);
    if (hits.length >= roomCreatePerMin) {
      createHits.set(s.ip, hits);
      error(s, 'rate_limit', 'too many rooms created');
      return false;
    }
    hits.push(now);
    createHits.set(s.ip, hits);
    counters.roomsCreated++;
    return true;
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
        log(`resume room=${known.room?.code ?? '-'}`);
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
          if (rooms.size >= maxRooms) {
            counters.roomLimitHits++;
            return error(s, 'server_full', 'server busy');
          }
          counters.roomsCreated++;
          room = new Room(makeCode(new Set(rooms.keys())), false, roomOpts, now);
          rooms.set(room.code, room);
          log(`room ${room.code} (quick) created`);
        }
        enter(s, room, now);
        return;
      }
      case 'create': {
        if (s.room && s.room.state !== 'ended') return error(s, 'already_in_room', 'leave first');
        if (!canCreateRoom(s, now)) return;
        const room = new Room(makeCode(new Set(rooms.keys())), true, { ...roomOpts, capacity: msg.cap ?? roomOpts.capacity, difficulty: msg.difficulty ?? PUBLIC_DIFFICULTY }, now);
        rooms.set(room.code, room);
        log(`room ${room.code} (private, ${room.opts.capacity} seats) created`);
        enter(s, room, now);
        return;
      }
      case 'rematch': {
        const old = s.room;
        if (!old || old.state !== 'ended') return error(s, 'not_in_room', 'no finished match');
        let room = old.rematchCode ? rooms.get(old.rematchCode) : undefined;
        if (!room || !room.canJoin()) {
          if (!canCreateRoom(s, now)) return;
          room = new Room(makeCode(new Set(rooms.keys())), true, { ...roomOpts, capacity: old.opts.capacity, difficulty: old.opts.difficulty }, now);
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

  /** Browser pages may only connect from this server's own origin (or ALLOWED_ORIGINS). Non-browser clients send no Origin. */
  function originAllowed(req: IncomingMessage): boolean {
    const origin = req.headers.origin?.toString().toLowerCase().replace(/\/$/, '');
    if (!origin) return true;
    if (allowedOrigins.has(origin)) return true;
    const host = (req.headers['x-forwarded-host'] ?? req.headers.host ?? '').toString().toLowerCase();
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const ip = clientIp(req);
    if (!originAllowed(req)) {
      counters.rejectedOrigin++;
      ws.close(1008, 'origin');
      return;
    }
    if (sessions.size >= maxConn) {
      counters.rejectedBusy++;
      ws.close(1013, 'busy');
      return;
    }
    if ((perIp.get(ip) ?? 0) >= maxPerIp) {
      counters.rejectedPerIp++;
      ws.close(1013, 'busy');
      return;
    }
    counters.connections++;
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
        counters.protocolErrors++;
        if (++s.strikes > RATE.strikeKick) ws.close(1008, 'protocol violations');
        else error(s, 'bad_message', 'malformed message');
        return;
      }
      const cost = msg.t === 'i' || msg.t === 'ping' ? 1 : RATE.lobbyCost;
      if (s.tokens < cost) {
        counters.rateLimited++;
        if (++s.dropped > RATE.dropKick) ws.close(1008, 'rate limit');
        else if (s.dropped % 50 === 1) error(s, 'rate_limit', 'slow down');
        return;
      }
      s.tokens -= cost;
      try {
        handle(s, msg, now);
      } catch (e) {
        // A bug must never take the whole server down: drop this client, keep everyone else playing.
        counters.serverErrors++;
        log(`message handler error: ${(e as Error).stack ?? e}`);
        error(s, 'server_error', 'internal error');
        ws.close(1011, 'error');
      }
    });
    ws.on('close', () => {
      sessions.delete(s);
      const left = (perIp.get(ip) ?? 1) - 1;
      if (left > 0) perIp.set(ip, left);
      else perIp.delete(ip);
      try {
        if (s.member) s.member.disconnectedAt = Date.now();
        if (s.member && s.room) {
          const lobby = s.room.state === 'lobby';
          s.room.disconnect(s.member, Date.now());
          if (lobby) byToken.set(s.member.token, { member: s.member, room: null });
          log(`disconnect room=${s.room.code} (AI takes over if in match)`);
        } else if (s.member && s.member.conn === s.conn) s.member.conn = null;
      } catch (e) {
        counters.serverErrors++;
        log(`close handler error: ${(e as Error).message}`);
      }
    });
    ws.on('error', () => undefined);
  });

  // Game loop: rooms tick on their own accumulators; ~200 Hz polling keeps jitter low.
  let lastLoop = Date.now();
  let loopN = 0;
  let loopAvg = 0;
  const loop = setInterval(() => {
    const now = Date.now();
    counters.lagMaxMs = Math.max(counters.lagMaxMs, now - lastLoop - 5);
    lastLoop = now;
    const t0 = performance.now();
    for (const [code, room] of rooms) {
      const before = room.state;
      try {
        room.update(now);
      } catch (e) {
        // Isolate a failing room: its players get an error, every other room keeps running.
        counters.serverErrors++;
        log(`room ${code} crashed: ${(e as Error).stack ?? e}`);
        for (const m of room.members) m.conn?.send({ t: 'error', code: 'server_error', msg: 'match aborted' });
        closeRoom(code, room);
        continue;
      }
      if (before === 'lobby' && room.state === 'playing') counters.matchesStarted++;
      if (before === 'playing' && room.state === 'ended') counters.matchesCompleted++;
      if (room.state === 'lobby' && now - room.createdAt > lobbyMaxMs) {
        counters.lobbiesExpired++;
        for (const m of room.members) m.conn?.send({ t: 'error', code: 'lobby_expired', msg: 'lobby closed' });
        closeRoom(code, room);
        continue;
      }
      if (room.isDead(now)) closeRoom(code, room);
    }
    const dt = performance.now() - t0;
    loopN++;
    counters.loopMaxMs = Math.max(counters.loopMaxMs, Math.round(dt * 100) / 100);
    loopAvg += (dt - loopAvg) / Math.min(loopN, 2000);
    counters.loopAvgMs = Math.round(loopAvg * 1000) / 1000;
  }, 5);

  function closeRoom(code: string, room: Room): void {
    rooms.delete(code);
    for (const m of room.members) {
      const entry = byToken.get(m.token);
      if (entry?.room === room) {
        if (m.conn) byToken.set(m.token, { member: m, room: null });
        else byToken.delete(m.token);
      }
    }
    for (const s of sessions) if (s.room === room) s.room = null;
    log(`room ${code} closed`);
  }

  // Housekeeping: forget reconnection tokens of players gone for 10 minutes, and stale rate-limit buckets.
  const housekeeping = setInterval(() => {
    const now = Date.now();
    for (const [token, entry] of byToken) {
      const m = entry.member;
      if (!m.conn && !entry.room && m.disconnectedAt && now - m.disconnectedAt > 10 * 60_000) byToken.delete(token);
    }
    for (const [ip, h] of beaconHits) if (now - h.since > 60_000) beaconHits.delete(ip);
    for (const [ip, hits] of createHits) if (!hits.some((t) => now - t < 60_000)) createHits.delete(ip);
  }, 60_000);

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
        counters,
        shutdown: () => {
          for (const x of sessions) x.conn.send({ t: 'error', code: 'server_restart', msg: 'server restarting' });
          return new Promise<void>((done) => setTimeout(done, 300)).then(() => closeAll());
        },
        close: () => closeAll(),
      });
      function closeAll(): Promise<void> {
        return (
          new Promise<void>((done) => {
            clearInterval(loop);
            clearInterval(heartbeat);
            clearInterval(housekeeping);
            for (const s of sessions) s.ws.terminate();
            wss.close(() => http.close(() => done()));
          })
        );
      }
    });
  });
}
