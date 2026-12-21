import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer, parseClientMsg, type RunningServer } from '../src/server/server.ts';
import { applySnapshot, VIEW_HH, VIEW_HW } from '../src/net/codec.ts';
import { PROTOCOL_VERSION, type ServerMsg, type WireSnapshot } from '../src/net/protocol.ts';
import { World } from '../src/sim/world.ts';
import { CONFIG } from '../src/shared/config.ts';

const servers: RunningServer[] = [];
const KEY = 'test-metrics-key-0123456789';
after(async () => {
  for (const s of servers) await s.close();
});

async function server(room: Record<string, number> = {}): Promise<RunningServer> {
  const s = await startServer({ port: 0, host: '127.0.0.1', metricsKey: KEY, room: { durationSec: 6, countdownSec: 1, quickWaitMs: 300, linger: 2000, ...room }, log: () => undefined });
  servers.push(s);
  return s;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

interface Client {
  ws: WebSocket;
  msgs: ServerMsg[];
  send(o: unknown): void;
  raw(s: string): void;
  wait<T extends ServerMsg['t']>(t: T, ms?: number, pred?: (m: Extract<ServerMsg, { t: T }>) => boolean): Promise<Extract<ServerMsg, { t: T }>>;
  closed: Promise<number>;
}

async function client(port: number, name: string, token?: string): Promise<Client> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const msgs: ServerMsg[] = [];
  ws.on('message', (d: Buffer) => msgs.push(JSON.parse(d.toString()) as ServerMsg));
  const closed = new Promise<number>((r) => ws.on('close', (code: number) => r(code)));
  await new Promise<void>((r, j) => {
    ws.on('open', () => r());
    ws.on('error', (e: Error) => j(e));
  });
  const c: Client = {
    ws,
    msgs,
    send: (o) => ws.send(JSON.stringify(o)),
    raw: (s) => ws.send(s),
    closed,
    wait: async (t, ms = 5000, pred) => {
      const t0 = Date.now();
      for (;;) {
        const m = msgs.find((x) => x.t === t && (!pred || pred(x as never))) as never;
        if (m) return m;
        if (Date.now() - t0 > ms) throw new Error(`timeout waiting for ${t}; got ${[...new Set(msgs.map((x) => x.t))].join(',')}`);
        await sleep(20);
      }
    },
  };
  c.send({ t: 'hello', v: PROTOCOL_VERSION, name, token });
  return c;
}

const snaps = (c: Client): WireSnapshot[] => c.msgs.filter((m): m is WireSnapshot => m.t === 's');

test('protocol: strict message validation', () => {
  assert.equal(parseClientMsg('not json'), null);
  assert.equal(parseClientMsg('[]'), null);
  assert.equal(parseClientMsg('{"t":"nope"}'), null);
  assert.equal(parseClientMsg('{"t":"i","s":1,"mx":"x","my":0,"ax":0,"ay":0,"b":0}'), null);
  assert.equal(parseClientMsg('{"t":"i","s":1,"mx":0,"my":0,"ax":0,"ay":0,"b":130}'), null);
  assert.equal(parseClientMsg('{"t":"join","code":"<script>"}'), null);
  const m = parseClientMsg('{"t":"i","s":3,"mx":50,"my":0,"ax":0,"ay":-1,"b":3}');
  assert.deepEqual(m, { t: 'i', s: 3, mx: 1, my: 0, ax: 0, ay: -1, b: 3 });
  const h = parseClientMsg('{"t":"hello","v":1,"name":"<b>Évil</b> name too long"}');
  assert.ok(h && h.t === 'hello' && !/[<>]/.test(h.name) && h.name.length <= 12);
});

test('server: health endpoint and wrong protocol version', async () => {
  const s = await server();
  const res = await fetch(`http://127.0.0.1:${s.port}/health`);
  const body = (await res.json()) as { ok: boolean };
  assert.equal(body.ok, true);
  const c = await client(s.port, 'Old');
  c.send({ t: 'hello', v: 999, name: 'x' });
  const ws = new WebSocket(`ws://127.0.0.1:${s.port}/ws`);
  await new Promise<void>((r) => ws.on('open', () => r()));
  ws.send(JSON.stringify({ t: 'hello', v: 999, name: 'x' }));
  const code = await new Promise<number>((r) => ws.on('close', (k: number) => r(k)));
  assert.equal(code, 4000);
  c.ws.close();
});

test('quick match: two humans + AI fill, authoritative movement, acknowledged inputs, match end', async () => {
  const s = await server();
  const a = await client(s.port, 'Alice');
  const b = await client(s.port, 'Bob');
  await a.wait('welcome');
  await b.wait('welcome');
  a.send({ t: 'quick' });
  b.send({ t: 'quick' });
  const sa = await a.wait('start');
  const sb = await b.wait('start');
  assert.notEqual(sa.you, sb.you);
  assert.equal(sa.players.length, CONFIG.match.playerCount);
  assert.equal(sa.players.filter((p) => p.isAI).length, CONFIG.match.playerCount - 2, 'AI fill clearly flagged');
  assert.equal(sa.seed, sb.seed);
  await a.wait('s', 3000, (m) => m.ph === 1);
  const first = snaps(a).at(-1)!;
  const x0 = first.u.find((u) => u[0] === sa.you + 1)![3]!;
  let seq = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 1500) {
    a.send({ t: 'i', s: ++seq, mx: 50, my: 0, ax: 0, ay: -1, b: 0 }); // mx clamped to 1
    await sleep(33);
  }
  await sleep(150);
  const last = snaps(a).at(-1)!;
  const x1 = last.u.find((u) => u[0] === sa.you + 1)![3]!;
  const maxSpeed = CONFIG.commander.baseSpeed * CONFIG.tiers[0]!.speedMult;
  assert.ok(x1 - x0 > 100, `commander moved (${x1 - x0})`);
  assert.ok(x1 - x0 <= maxSpeed * 1.75, `speed bounded by the server (${x1 - x0})`);
  assert.ok(last.ack > 30 && last.ack <= seq, `inputs acknowledged (${last.ack}/${seq})`);
  // Interest management: everything but commanders lies near the player.
  const me = last.u.find((u) => u[0] === sa.you + 1)!;
  for (const u of last.u) {
    if (u[1]! % 3 === 2) continue;
    assert.ok(Math.abs(u[3]! - me[3]!) <= VIEW_HW + 1 && Math.abs(u[4]! - me[4]!) <= VIEW_HH + 1);
  }
  const end = await a.wait('end', 9000);
  await b.wait('end', 2000);
  assert.equal(end.ranking.length, CONFIG.match.playerCount);
  a.ws.close();
  b.ws.close();
});

test('private room: code, join, host-only start, unknown code', async () => {
  const s = await server();
  const host = await client(s.port, 'Host');
  const guest = await client(s.port, 'Guest');
  const intruder = await client(s.port, 'Nope');
  await host.wait('welcome');
  host.send({ t: 'create' });
  const lobby = await host.wait('lobby');
  assert.equal(lobby.private, true);
  assert.ok(/^[A-Z0-9]{4}$/.test(lobby.code));
  assert.equal(lobby.startsIn, null, 'private rooms wait for the host');
  await guest.wait('welcome');
  guest.send({ t: 'join', code: lobby.code.toLowerCase() });
  await guest.wait('lobby', 3000, (m) => m.slots.length === 2);
  guest.send({ t: 'start' });
  const err = await guest.wait('error');
  assert.equal(err.code, 'not_host');
  await intruder.wait('welcome');
  intruder.send({ t: 'join', code: 'ZZZZ' });
  assert.equal((await intruder.wait('error')).code, 'room_not_found');
  host.send({ t: 'start' });
  const st = await guest.wait('start');
  assert.equal(st.code, lobby.code);
  assert.equal(st.players.filter((p) => !p.isAI).length, 2);
  for (const c of [host, guest, intruder]) c.ws.close();
});

test('disconnect → AI substitution; reconnect with token → control restored', async () => {
  const s = await server({ durationSec: 20 });
  const a = await client(s.port, 'Alice');
  const b = await client(s.port, 'Bob');
  const wa = await a.wait('welcome');
  await b.wait('welcome');
  a.send({ t: 'create' });
  const lobby = await a.wait('lobby');
  b.send({ t: 'join', code: lobby.code });
  await a.wait('lobby', 3000, (m) => m.slots.length === 2);
  a.send({ t: 'start' });
  const sa = await a.wait('start');
  await b.wait('s', 3000);
  a.ws.close();
  await sleep(400);
  const after1 = snaps(b).at(-1)!;
  assert.equal(after1.p[sa.you]![12], 1, 'AI took over the disconnected player');
  const a2 = await client(s.port, 'Alice', wa.token);
  const w2 = await a2.wait('welcome');
  assert.equal(w2.resumed, true);
  const resume = await a2.wait('start');
  assert.equal(resume.resume, true);
  assert.equal(resume.you, sa.you);
  await a2.wait('s', 3000);
  await sleep(300);
  assert.equal(snaps(b).at(-1)!.p[sa.you]![12], 0, 'human back in control');
  a2.ws.close();
  b.ws.close();
});

test('abuse: malformed spam, input flood and oversized payloads are contained', async () => {
  const s = await server({ durationSec: 20 });
  const c = await client(s.port, 'Spam');
  await c.wait('welcome');
  for (let i = 0; i < 10; i++) c.raw('{{garbage');
  assert.ok(c.msgs.length >= 1);
  await c.wait('error', 2000, (m) => m.code === 'bad_message');
  const f = await client(s.port, 'Flood');
  await f.wait('welcome');
  f.send({ t: 'quick' });
  await f.wait('start');
  for (let i = 0; i < 900; i++) f.send({ t: 'i', s: i + 1, mx: 1, my: 0, ax: 0, ay: 0, b: 0 });
  const code = await Promise.race([f.closed, sleep(3000).then(() => -1)]);
  assert.ok(code === 1008 || f.msgs.some((m) => m.t === 'error' && m.code === 'rate_limit'), 'flood rate-limited');
  const big = await client(s.port, 'Big');
  await big.wait('welcome');
  big.raw(JSON.stringify({ t: 'ping', c: 1, pad: 'x'.repeat(4000) }));
  const bc = await Promise.race([big.closed, sleep(2000).then(() => -1)]);
  assert.equal(bc, 1009, 'oversized frame closes the socket');
  const res = await fetch(`http://127.0.0.1:${s.port}/health`);
  assert.equal(res.status, 200, 'server still healthy');
  c.ws.close();
});

test('client mirror: applying snapshots rebuilds a consistent world', async () => {
  const s = await server({ durationSec: 20 });
  const a = await client(s.port, 'Mirror');
  await a.wait('welcome');
  a.send({ t: 'quick' });
  const st = await a.wait('start');
  await a.wait('s', 3000, (m) => m.ph === 1);
  await sleep(1500);
  const mirror = new World({ seed: st.seed, players: st.players, durationSec: st.durationSec, countdownSec: st.countdownSec, initialNeutrals: 0, disableSpawning: true, disableEvents: true });
  for (const snap of snaps(a)) applySnapshot(mirror, snap, st.you);
  const last = snaps(a).at(-1)!;
  assert.equal(mirror.tick, last.k);
  assert.equal(mirror.units.filter((u) => u.active || u.role === 'commander').length >= last.u.length, true);
  for (const u of last.u) {
    const m = mirror.unit(u[0]!)!;
    assert.equal(Math.round(m.x), u[3]);
    assert.equal(Math.round(m.y), u[4]);
  }
  assert.equal(mirror.buildings.length, last.b.length);
  a.ws.close();
});

test('revenge challenge: rematch room with the same opponents; creator capacity', async () => {
  const s = await server({ durationSec: 3 });
  const a = await client(s.port, 'Ann');
  const b = await client(s.port, 'Ben');
  await a.wait('welcome');
  await b.wait('welcome');
  a.send({ t: 'create', cap: 3 });
  const lobby = await a.wait('lobby');
  assert.equal(lobby.capacity, 3);
  b.send({ t: 'join', code: lobby.code });
  await a.wait('lobby', 3000, (m) => m.slots.length === 2);
  a.send({ t: 'start' });
  const st = await a.wait('start');
  assert.equal(st.players.length, 3);
  await a.wait('end', 8000);
  await b.wait('end', 2000);
  b.send({ t: 'rematch' });
  const offer = await a.wait('rematch');
  assert.equal(offer.from, 'Ben');
  a.send({ t: 'rematch' });
  const l2 = await a.wait('lobby', 3000, (m) => m.code === offer.code && m.slots.length === 2);
  assert.equal(l2.private, true);
  assert.notEqual(l2.code, lobby.code);
  a.ws.close();
  b.ws.close();
});

test('analytics beacon: whitelisted anonymous events aggregate into product metrics', async () => {
  const s = await server();
  const iid = 'a'.repeat(32);
  const now = Date.now();
  const ev = (n: string, extra: Record<string, unknown> = {}) => ({ n, t: now, i: iid, s: 's1', ...extra });
  const res = await fetch(`http://127.0.0.1:${s.port}/a`, { method: 'POST', body: JSON.stringify([ev('app_open'), ev('match_end', { p: { rank: 1 } }), ev('invite_share'), ev('invite_open'), ev('evil_event'), { n: 'app_open', t: 'x' }]) });
  assert.equal(res.status, 204);
  assert.equal((await fetch(`http://127.0.0.1:${s.port}/metrics`)).status, 404, 'metrics need the key');
  assert.equal((await fetch(`http://127.0.0.1:${s.port}/metrics?key=wrong-key-0123456789`)).status, 404);
  const m = (await (await fetch(`http://127.0.0.1:${s.port}/metrics`, { headers: { authorization: `Bearer ${KEY}` } })).json()) as Record<string, number>;
  assert.equal(m.installs, 1);
  assert.equal(m.invitesSent, 1);
  assert.equal(m.inviteConversion, 1);
  assert.equal(m.matchesPerPlayer, 1);
});

test('viral replay: server keeps a deterministic input log (no video) and re-simulation matches the live match', async () => {
  const { runReplay } = await import('../src/sim/replay.ts');
  const s = await server({ durationSec: 5 });
  const a = await client(s.port, 'Alice');
  const b = await client(s.port, 'Bob');
  await a.wait('welcome');
  await b.wait('welcome');
  a.send({ t: 'create' });
  const lobby = await a.wait('lobby');
  b.send({ t: 'join', code: lobby.code });
  await a.wait('lobby', 3000, (m) => m.slots.length === 2);
  a.send({ t: 'start' });
  await a.wait('start');
  await b.wait('start');
  // Humans move, aim, fire, hack; Bob drops out mid-match (AI substitution is in the log too).
  let seq = 0;
  const iv = setInterval(() => {
    seq++;
    a.send({ t: 'i', s: seq, mx: Math.cos(seq / 7) * 0.9, my: Math.sin(seq / 9), ax: 0.3, ay: -0.7, b: seq % 10 < 4 ? 1 : seq % 17 === 0 ? 2 : 0 });
    if (seq < 60) b.send({ t: 'i', s: seq, mx: -0.5, my: 0.25, ax: -1, ay: 0, b: 1 });
  }, 33);
  await sleep(2500);
  b.ws.close();
  await a.wait('end', 10000);
  clearInterval(iv);
  a.send({ t: 'replay' });
  const r = await a.wait('replay', 5000);
  const room = [...s.rooms.values()].find((x) => x.code === lobby.code)!;
  assert.ok(r.data.inputs[0]!.length > 10, 'human inputs recorded');
  assert.ok(r.data.ai.some((x) => x[2] === 1), 'AI substitution recorded');
  assert.equal(r.data.hash, room.world!.hash());
  assert.equal(runReplay(r.data).hash(), room.world!.hash(), 'client-side re-simulation is exact');
  assert.ok(JSON.stringify(r.data).length < 60_000);
  assert.ok(room.world!.aiMemory.every((m) => !m.brain), 'fairness: no custom AI Lab agent in human matches');
  a.ws.close();
});

test('sync: shots and hacks decided by the server are seen by the other client (authoritative)', async () => {
  const s = await server({ durationSec: 30 });
  const a = await client(s.port, 'Alice');
  const b = await client(s.port, 'Bob');
  await a.wait('welcome');
  await b.wait('welcome');
  a.send({ t: 'create', cap: 2 });
  const lobby = await a.wait('lobby');
  b.send({ t: 'join', code: lobby.code });
  await a.wait('lobby', 3000, (m) => m.slots.length === 2);
  a.send({ t: 'start' });
  const sa = await a.wait('start');
  const sb = await b.wait('start');
  const room = [...s.rooms.values()].find((r) => r.code === lobby.code)!;
  const w = room.world!;
  while (w.phase !== 'playing') await sleep(50);
  const pa = w.players[sa.you]!;
  const pb = w.players[sb.you]!;
  const ca = w.core(pa);
  const cb = w.core(pb);
  // Stage a duel on open ground: B stands 140 px east of A, no spawn shields.
  const spot = w.freeSpotNear(ca.x, ca.y, 10);
  ca.x = spot.x;
  ca.y = spot.y;
  cb.x = ca.x + 140;
  cb.y = ca.y;
  pa.shieldUntil = 0;
  pb.shieldUntil = 0;
  const hp0 = cb.hp;
  let seq = 0;
  const fire = setInterval(() => a.send({ t: 'i', s: ++seq, mx: 0, my: 0, ax: 1, ay: 0, b: 1 }), 33);
  const hold = setInterval(() => {
    cb.x = ca.x + 140;
    cb.y = ca.y;
  }, 10);
  await sleep(1200);
  clearInterval(fire);
  clearInterval(hold);
  assert.ok(cb.hp < hp0 || !pb.alive, `server applied A's shots to B (hp ${hp0} → ${cb.hp})`);
  // B's own view (from its snapshots) shows the damage too.
  const mirrorB = new World({ seed: sb.seed, players: sb.players.map((p) => ({ ...p })), durationSec: sb.durationSec, countdownSec: sb.countdownSec, initialNeutrals: 0, disableSpawning: true, disableEvents: true });
  for (const sn of snaps(b)) applySnapshot(mirrorB, sn, sb.you);
  const bView = mirrorB.players[sb.you]!;
  assert.ok(!bView.alive || mirrorB.core(bView).hp < hp0, 'B sees the damage it received');

  // Hack: one of B's robots stands next to A; A hacks it; both clients see the new owner.
  const victim = w.createUnit('worker', ca.x + 90, ca.y);
  w.addFollower(pb, victim);
  pa.energy = CONFIG.energy.max;
  pa.hackReadyAt = 0;
  const hackLoop = setInterval(() => {
    victim.x = ca.x + 90;
    victim.y = ca.y;
    victim.immuneUntil = 0;
    a.send({ t: 'i', s: ++seq, mx: 0, my: 0, ax: 1, ay: 0, b: 2 });
  }, 33);
  const t0 = Date.now();
  while (victim.owner !== pa.id && Date.now() - t0 < 6000) await sleep(50);
  clearInterval(hackLoop);
  assert.equal(victim.owner, pa.id, 'server transferred the hacked robot to A');
  await sleep(300);
  for (const viewer of [b, a]) {
    const st = viewer === a ? sa : sb;
    const mirror = new World({ seed: st.seed, players: st.players.map((p) => ({ ...p })), durationSec: st.durationSec, countdownSec: st.countdownSec, initialNeutrals: 0, disableSpawning: true, disableEvents: true });
    for (const sn of snaps(viewer)) applySnapshot(mirror, sn, st.you);
    assert.equal(mirror.unit(victim.id)?.owner, pa.id, `${viewer === a ? 'A' : 'B'} sees the robot change owner`);
  }
  a.ws.close();
  b.ws.close();
});

test('v0.4.3 sync: portals in setup; an exclusive crate is awarded once by the server; a teleport is seen by both clients', async () => {
  const s = await server({ durationSec: 40 });
  const a = await client(s.port, 'Alice');
  const b = await client(s.port, 'Bob');
  await a.wait('welcome');
  await b.wait('welcome');
  a.send({ t: 'create', cap: 2 });
  const lobby = await a.wait('lobby');
  b.send({ t: 'join', code: lobby.code });
  await a.wait('lobby', 3000, (m) => m.slots.length === 2);
  a.send({ t: 'start' });
  const sa = await a.wait('start');
  const sb = await b.wait('start');
  assert.equal(sa.portals?.length, CONFIG.chaos.portals.pairs * 2, 'portals sent in the match setup');
  assert.deepEqual(sa.portals, sb.portals);
  await a.wait('s', 4000, (m) => m.ph === 1);
  const room = [...s.rooms.values()].find((x) => x.code === lobby.code)!;
  const w = room.world!;
  // Both commanders on the same crate (server-side), tie broken deterministically.
  const ca = w.core(w.players[sa.you]!);
  const cb = w.core(w.players[sb.you]!);
  ca.x = 1790;
  ca.y = 450;
  cb.x = 1810;
  cb.y = 450;
  w.pickups.push({ id: 900, kind: 'crate', rarity: 2, x: 1800, y: 450, expireTick: w.tick + 900 });
  // Only this crate (AIs may legitimately pick up other crates during the match).
  const ours = (e: WireSnapshot['e'][number]): boolean => e.t === 'pickup' && Math.round(e.x) === 1800 && Math.round(e.y) === 450;
  const gotA = await a.wait('s', 3000, (m) => m.e.some(ours));
  await b.wait('s', 3000, (m) => m.e.some(ours));
  await sleep(300);
  const pickA = snaps(a).flatMap((m) => m.e).filter(ours);
  const pickB = snaps(b).flatMap((m) => m.e).filter(ours);
  assert.equal(pickA.length, 1, 'awarded exactly once');
  assert.deepEqual(pickA, pickB, 'both clients see the same winner and reward');
  assert.ok(!(snaps(a).at(-1)!.pk ?? []).some((q) => q[0] === 900), 'crate gone for everyone');
  assert.ok(gotA);
  // Bob steps into a portal: the server teleports his army; both clients get the event.
  const q = w.portals[0]!;
  const bob = w.players[sb.you]!;
  const army = bob.followerCount;
  const hold = setInterval(() => {
    if (bob.teleportTick < 0 || w.tick - bob.teleportTick > 200) {
      cb.x = q.x;
      cb.y = q.y;
    }
  }, 10);
  await b.wait('s', 4000, (m) => m.e.some((e) => e.t === 'teleport'));
  await a.wait('s', 4000, (m) => m.e.some((e) => e.t === 'teleport'));
  clearInterval(hold);
  assert.ok(bob.followerCount >= army, `army preserved (${army} → ${bob.followerCount}; robots can only be recruited meanwhile)`);
  assert.deepEqual(w.checkInvariants(), []);
  a.ws.close();
  b.ws.close();
});
