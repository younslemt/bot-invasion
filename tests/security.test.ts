import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { startServer, type RunningServer, type ServerOptions } from '../src/server/server.ts';
import { PROTOCOL_VERSION, type ServerMsg } from '../src/net/protocol.ts';
import { loadConfig } from '../src/server/config.ts';

const KEY = 'security-test-key-0123456789';
const servers: RunningServer[] = [];
after(async () => {
  for (const s of servers) await s.close();
});
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function server(o: Partial<ServerOptions> = {}): Promise<RunningServer> {
  const s = await startServer({ port: 0, host: '127.0.0.1', metricsKey: KEY, room: { durationSec: 5, countdownSec: 1, quickWaitMs: 5000, linger: 1000 }, log: () => undefined, ...o });
  servers.push(s);
  return s;
}

interface C {
  ws: WebSocket;
  msgs: ServerMsg[];
  closed: Promise<number>;
  send(o: unknown): void;
  wait(t: ServerMsg['t'], pred?: (m: ServerMsg) => boolean, ms?: number): Promise<ServerMsg>;
}
function client(port: number, headers: Record<string, string> = {}): C {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers });
  const msgs: ServerMsg[] = [];
  ws.on('message', (d: Buffer) => msgs.push(JSON.parse(d.toString()) as ServerMsg));
  const closed = new Promise<number>((r) => ws.on('close', (code: number) => r(code)));
  ws.on('error', () => undefined);
  const c: C = {
    ws,
    msgs,
    closed,
    send: (o) => ws.send(JSON.stringify(o)),
    wait: async (t, pred, ms = 3000) => {
      const t0 = Date.now();
      for (;;) {
        const m = msgs.find((x) => x.t === t && (!pred || pred(x)));
        if (m) return m;
        if (Date.now() - t0 > ms) throw new Error(`timeout ${t}: ${JSON.stringify(msgs.map((x) => x.t))}`);
        await sleep(15);
      }
    },
  };
  ws.on('open', () => c.send({ t: 'hello', v: PROTOCOL_VERSION, name: 'T' }));
  return c;
}

test('websocket origin policy: same host or ALLOWED_ORIGINS only (non-browser clients allowed)', async () => {
  const s = await server({ allowedOrigins: ['https://friend.example'] });
  const evil = client(s.port, { origin: 'https://evil.example' });
  assert.equal(await evil.closed, 1008);
  const same = client(s.port, { origin: `http://127.0.0.1:${s.port}` });
  await same.wait('welcome');
  const listed = client(s.port, { origin: 'https://friend.example' });
  await listed.wait('welcome');
  const native = client(s.port);
  await native.wait('welcome');
  assert.equal(s.counters.rejectedOrigin, 1);
  for (const c of [same, listed, native]) c.ws.close();
});

test('capacity: connection cap answers "busy" (1013); global room cap answers server_full', async () => {
  const s = await server({ maxConnections: 2, maxRooms: 1 });
  const a = client(s.port);
  const b = client(s.port);
  await a.wait('welcome');
  await b.wait('welcome');
  const c = client(s.port);
  assert.equal(await c.closed, 1013);
  a.send({ t: 'create' });
  await a.wait('lobby');
  b.send({ t: 'create' });
  const e = await b.wait('error');
  assert.equal(e.t === 'error' && e.code, 'server_full');
  assert.ok(s.counters.rejectedBusy >= 1 && s.counters.roomLimitHits >= 1);
  a.ws.close();
  b.ws.close();
});

test('abuse: per-IP room creation budget and per-IP connection cap; proxy IP only when trusted', async () => {
  const s = await server({ roomCreatePerMin: 2, maxPerIp: 3 });
  const a = client(s.port);
  await a.wait('welcome');
  for (let i = 0; i < 3; i++) {
    a.send({ t: 'create' });
    await sleep(80);
    a.send({ t: 'leave' });
    await sleep(80);
  }
  await a.wait('error', (m) => m.t === 'error' && m.code === 'rate_limit');
  // Spoofed X-Real-IP is ignored without trustProxy: the 4th socket from this IP is refused.
  const more = [client(s.port, { 'x-real-ip': '1.1.1.1' }), client(s.port, { 'x-real-ip': '2.2.2.2' })];
  await more[0]!.wait('welcome');
  await more[1]!.wait('welcome');
  const extra = client(s.port, { 'x-real-ip': '3.3.3.3' });
  assert.equal(await extra.closed, 1013);
  const p = await server({ trustProxy: true, maxPerIp: 1 });
  const x = client(p.port, { 'x-real-ip': '10.0.0.1' });
  const y = client(p.port, { 'x-real-ip': '10.0.0.2' });
  await x.wait('welcome');
  await y.wait('welcome');
  const z = client(p.port, { 'x-real-ip': '10.0.0.1' });
  assert.equal(await z.closed, 1013, 'per-IP cap uses the proxy-provided address');
  for (const c of [a, ...more, x, y]) c.ws.close();
});

test('abandoned private lobbies expire; graceful shutdown warns connected players', async () => {
  const s = await server({ lobbyMaxMs: 400 });
  const a = client(s.port);
  await a.wait('welcome');
  a.send({ t: 'create' });
  await a.wait('lobby');
  await a.wait('error', (m) => m.t === 'error' && m.code === 'lobby_expired', 3000);
  assert.equal(s.rooms.size, 0);
  const b = await server();
  const c = client(b.port);
  await c.wait('welcome');
  const done = b.shutdown();
  await c.wait('error', (m) => m.t === 'error' && m.code === 'server_restart');
  await done;
  servers.splice(servers.indexOf(b), 1);
});

test('http: security headers + CSP hash, whitelisted static files, protected admin, beacon rate limit', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bi-'));
  writeFileSync(join(dir, 'index.html'), '<!DOCTYPE html><script>console.log(1)</script>');
  writeFileSync(join(dir, 'manifest.webmanifest'), '{"name":"x"}');
  writeFileSync(join(dir, 'secret.txt'), 'nope');
  const s = await server({ clientHtml: join(dir, 'index.html'), staticDir: dir, beaconPerMin: 3 });
  const base = `http://127.0.0.1:${s.port}`;
  const page = await fetch(`${base}/`);
  const csp = page.headers.get('content-security-policy') ?? '';
  assert.ok(/script-src 'self' 'sha256-[A-Za-z0-9+/=]+'/.test(csp) && csp.includes("connect-src 'self'") && !csp.includes("'unsafe-eval'"));
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await fetch(`${base}/manifest.webmanifest`)).status, 200);
  for (const bad of ['/secret.txt', '/..%2fsecret.txt', '/%2e%2e/package.json', '/sw.js']) assert.equal((await fetch(`${base}${bad}`)).status, 404, bad);
  assert.equal((await fetch(`${base}/admin`)).status, 404);
  const admin = await fetch(`${base}/admin`, { headers: { authorization: `Bearer ${KEY}` } });
  assert.equal(admin.status, 200);
  assert.ok((await admin.text()).includes('rapport bêta'));
  const health = (await (await fetch(`${base}/health`)).json()) as Record<string, unknown>;
  assert.deepEqual(Object.keys(health).sort(), ['ok', 'release', 'uptimeSec', 'version']);
  const codes: number[] = [];
  for (let i = 0; i < 5; i++) codes.push((await fetch(`${base}/a`, { method: 'POST', body: '[]' })).status);
  assert.deepEqual(codes, [204, 204, 204, 429, 429]);
  assert.equal((await fetch(`${base}/a`, { method: 'PUT' })).status, 405);
});

test('analytics storage: retention pruning on start, no IP stored, server timestamps', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bi-a-'));
  const file = join(dir, 'a.jsonl');
  const old = { n: 'app_open', t: Date.now() - 200 * 86_400_000, i: 'b'.repeat(32), s: 'x' };
  const recent = { n: 'app_open', t: Date.now() - 86_400_000, i: 'c'.repeat(32), s: 'y' };
  writeFileSync(file, `${JSON.stringify(old)}\n${JSON.stringify(recent)}\nnot json\n`);
  const s = await server({ analyticsFile: file, analyticsRetentionDays: 90 });
  const kept = readFileSync(file, 'utf8').trim().split('\n');
  assert.equal(kept.length, 1, 'expired and corrupt lines removed');
  await fetch(`http://127.0.0.1:${s.port}/a`, { method: 'POST', body: JSON.stringify([{ n: 'match_start', t: 1, i: 'd'.repeat(32), s: 'z', p: { mode: 'online' } }]) });
  await sleep(100);
  const lines = readFileSync(file, 'utf8').trim().split('\n');
  const last = JSON.parse(lines.at(-1)!) as Record<string, unknown>;
  assert.ok((last.t as number) > Date.now() - 60_000, 'server receive time replaces the client clock');
  assert.ok(!JSON.stringify(last).includes('127.0.0.1'));
  const m = (await (await fetch(`http://127.0.0.1:${s.port}/metrics?key=${KEY}`)).json()) as Record<string, number>;
  assert.equal(m.installs, 2);
  assert.equal(m.onlineMatches, 1);
});

test('config: environment parsing with safe bounds', () => {
  const c = loadConfig({ PORT: '3000', MAX_ROOMS: '999999', MAX_PER_IP: '0', ALLOWED_ORIGINS: 'https://a.example/, https://b.example', RAILWAY_ENVIRONMENT: 'production' });
  assert.equal(c.port, 3000);
  assert.equal(c.maxRooms, 10_000);
  assert.equal(c.maxPerIp, 1);
  assert.deepEqual(c.allowedOrigins, ['https://a.example', 'https://b.example']);
  assert.equal(c.trustProxy, true);
  assert.equal(c.metricsKey, null);
  assert.throws(() => loadConfig({ METRICS_KEY: 'short' }));
  assert.throws(() => loadConfig({ PORT: 'abc' }));
  assert.equal(loadConfig({}).host, '0.0.0.0');
});

test('privileges: starts as root only to prepare the data volume, then runs unprivileged (fails closed)', { skip: process.getuid?.() !== 0 ? 'needs root' : false }, async () => {
  const { spawn } = await import('node:child_process');
  const { mkdtempSync, statSync, chmodSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const vol = mkdtempSync(join(tmpdir(), 'bi-vol-'));
  chmodSync(vol, 0o700); // root-owned, like a freshly mounted platform volume
  const port = 18000 + Math.floor(Math.random() * 1000);
  const start = (runAs: string) =>
    spawn(process.execPath, ['--import', 'tsx', 'src/server/main.ts'], {
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', RUN_AS: runAs, ANALYTICS_FILE: join(vol, 'data', 'analytics.jsonl') },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  const child = start('nobody');
  try {
    let ok = false;
    for (let i = 0; i < 60 && !ok; i++) {
      await new Promise((r) => setTimeout(r, 250));
      ok = await fetch(`http://127.0.0.1:${port}/health`).then((r) => r.ok, () => false);
    }
    assert.ok(ok, 'server answers /health');
    const status = (await import('node:fs')).readFileSync(`/proc/${child.pid}/status`, 'utf8');
    const uid = Number(/Uid:\s+(\d+)/.exec(status)![1]);
    assert.equal(uid, 65534, 'process runs as the unprivileged user');
    assert.equal(statSync(join(vol, 'data')).uid, 65534, 'data directory handed over to that user');
  } finally {
    child.kill('SIGTERM');
  }
  const bad = start('no-such-user-xyz');
  const code = await new Promise((r) => bad.on('exit', r));
  assert.equal(code, 1, 'unknown user → refuses to start (never silently runs as root)');
});
