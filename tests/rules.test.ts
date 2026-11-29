import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG, secToTicks } from '../src/shared/config.ts';
import { NEUTRAL } from '../src/shared/types.ts';
import { assertValid, grow, place, sandbox, steps } from './helpers.ts';

const P0 = 0;
const P1 = 1;

test('recruitment: a neutral inside the connection radius joins the network', () => {
  const w = sandbox(2);
  const a = w.players[P0]!;
  place(w, a, 1100, 500);
  const near = w.debug().spawnNeutral('bot01', 1130, 500);
  const far = w.debug().spawnNeutral('bot01', 1400, 500);
  steps(w, secToTicks(CONFIG.connect.timeSec) + 3);
  assert.equal(near.owner, P0);
  assert.equal(near.role, 'follower');
  assert.equal(far.role, 'neutral');
  assert.equal(a.followerCount, 1);
  assert.equal(a.stats.captured, 1);
  assertValid(w);
});

test('recruitment: a contested neutral goes to exactly one (the nearest) core', () => {
  const w = sandbox(2);
  place(w, w.players[P0]!, 1100, 500);
  place(w, w.players[P1]!, 1180, 500);
  const r = w.debug().spawnNeutral('bot01', 1130, 500);
  steps(w, 20);
  assert.equal(r.owner, P0);
  assert.equal(w.players[P0]!.followerCount + w.players[P1]!.followerCount, 1);
  assertValid(w);
});

test('energy: abilities are refused without energy and energy never goes negative', () => {
  const w = sandbox(1);
  const p = w.players[P0]!;
  p.energy = 10;
  w.setInput(P0, { mx: 0, my: 0, shield: true, overclock: true });
  w.step();
  assert.ok(w.events.some((e) => e.t === 'denied' && e.reason === 'energy'));
  assert.equal(w.isShielded(p), false);
  let activations = 0;
  for (let i = 0; i < 900; i++) {
    w.setInput(P0, { mx: 0, my: 0, shield: i % 2 === 0, overclock: i % 2 === 0 });
    w.step();
    activations += w.events.filter((e) => e.t === 'shield').length;
    assert.ok(p.energy >= 0 && p.energy <= CONFIG.energy.max, `energy ${p.energy}`);
  }
  // Cooldown bound: at most one shield per cooldown window.
  assert.ok(activations <= Math.ceil(900 / secToTicks(CONFIG.abilities.shield.cooldownSec)) + 1);
  assertValid(w);
});

test('shield: cost is paid once, cooldown blocks re-activation', () => {
  const w = sandbox(1);
  const p = w.players[P0]!;
  p.energy = 100;
  w.setInput(P0, { mx: 0, my: 0, shield: true, overclock: false });
  w.step();
  assert.ok(w.isShielded(p));
  const after = p.energy;
  assert.ok(Math.abs(after - (100 - CONFIG.abilities.shield.cost + CONFIG.energy.regenPerSec / CONFIG.tickRate)) < 0.5);
  w.setInput(P0, { mx: 0, my: 0, shield: false, overclock: false });
  w.step();
  w.setInput(P0, { mx: 0, my: 0, shield: true, overclock: false });
  w.step();
  assert.ok(w.events.some((e) => e.t === 'denied' && e.reason === 'cooldown'));
  assert.ok(p.energy > after - 1, 'no second payment');
});

/** B owns followers; A's core is parked just outside B's outermost follower. */
function raidSetup(bFollowers: number) {
  const w = sandbox(3);
  const a = w.players[P0]!;
  const b = w.players[P1]!;
  place(w, a, 400, 1500);
  place(w, w.players[2]!, 1800, 1500);
  place(w, b, 1100, 500);
  grow(w, b, bFollowers);
  const bc = w.core(b);
  let edge = w.robot(b.slots[0]!)!;
  for (let s = 0; s < b.followerCount; s++) {
    const r = w.robot(b.slots[s]!)!;
    if (Math.hypot(r.x - bc.x, r.y - bc.y) > Math.hypot(edge.x - bc.x, edge.y - bc.y)) edge = r;
  }
  const d = Math.hypot(edge.x - bc.x, edge.y - bc.y);
  place(w, a, edge.x + ((edge.x - bc.x) / d) * 34, edge.y + ((edge.y - bc.y) / d) * 34);
  return { w, a, b, edge };
}

test('conversion: touching an enemy follower converts it and costs energy', () => {
  const { w, a, b } = raidSetup(6);
  a.energy = 60;
  const before = b.followerCount;
  steps(w, secToTicks(CONFIG.infect.timeSec) + 4);
  assert.ok(a.stats.converted >= 1, 'converted');
  assert.equal(a.followerCount + b.followerCount, before);
  assert.ok(a.energy < 60, 'energy spent');
  const convert = w.robots.filter((r) => r.owner === P0 && r.role === 'follower');
  for (const r of convert) assert.ok(r.immuneUntil > w.tick, 'freshly converted robots are immune');
  assertValid(w);
});

test('conversion: impossible without enough energy', () => {
  const { w, a, b } = raidSetup(6);
  a.energy = 0;
  const before = b.followerCount;
  steps(w, secToTicks(CONFIG.infect.timeSec) + 10);
  assert.equal(b.followerCount, before);
  assert.equal(a.stats.converted, 0);
  assertValid(w);
});

test('shield: blocks infection and counts a successful defense', () => {
  const { w, a, b } = raidSetup(6);
  a.energy = 100;
  b.energy = 100;
  steps(w, Math.floor(secToTicks(CONFIG.infect.timeSec) * 0.6));
  assert.ok(a.infectProgress > 0.25);
  w.setInput(P1, { mx: 0, my: 0, shield: true, overclock: false });
  steps(w, 40);
  assert.equal(a.stats.converted, 0);
  assert.ok(b.stats.defenses >= 1);
  assertValid(w);
});

test('chain reaction: capped, needs energy, respects cooldown and SHIELD robots', () => {
  const { w, a, b } = raidSetup(40);
  a.energy = 100;
  const dbg = w.debug();
  const target = w.robot(b.slots[0]!)!;
  const before = b.followerCount;
  dbg.convert(target, a);
  const lost1 = before - b.followerCount;
  assert.ok(lost1 >= 1 && lost1 <= 1 + CONFIG.chain.maxTotal, `lost ${lost1}`);
  assert.ok(a.chainReadyAt > w.tick, 'chain cooldown armed');
  // Within cooldown: a second conversion takes exactly one robot.
  const b2 = b.followerCount;
  dbg.convert(w.robot(b.slots[1]!)!, a);
  assert.equal(b2 - b.followerCount, 1);
  assert.ok(a.energy >= 0);
  assertValid(w);
});

test('chain reaction: without spare energy chained robots drop to neutral instead', () => {
  const { w, a, b } = raidSetup(40);
  a.energy = CONFIG.infect.cost; // pays for the first robot only
  const before = b.followerCount;
  w.debug().convert(w.robot(b.slots[0]!)!, a);
  const lost = before - b.followerCount;
  assert.equal(a.followerCount, 1);
  const dropped = w.robots.filter((r) => r.role === 'neutral').length;
  assert.equal(dropped, lost - 1);
  assert.equal(a.energy, 0);
  assertValid(w);
});

test('chain reaction: SHIELD robots never propagate', () => {
  const w = sandbox(2);
  const a = w.players[P0]!;
  const b = w.players[P1]!;
  place(w, a, 400, 1500);
  place(w, b, 1100, 500);
  grow(w, b, 30, 'shield');
  a.energy = 100;
  const before = b.followerCount;
  w.debug().convert(w.robot(b.slots[0]!)!, a);
  assert.equal(before - b.followerCount, 1);
});

test('immunity: a converted robot cannot be stolen straight back', () => {
  const { w, a, b, edge } = raidSetup(6);
  a.energy = 100;
  b.energy = 100;
  w.debug().convert(edge, a);
  assert.equal(edge.owner, P0);
  // Put B's core right on the robot: it must not reconvert during immunity.
  place(w, b, edge.x + 30, edge.y);
  place(w, a, 300, 300);
  steps(w, secToTicks(CONFIG.infect.immunitySec) - 10);
  assert.notEqual(edge.owner, P1);
  assertValid(w);
});

test('simultaneous conversion attempts: exactly one winner, no duplicated robot', () => {
  const w = sandbox(3);
  const a = w.players[P0]!;
  const b = w.players[P1]!;
  const c = w.players[2]!;
  place(w, a, 300, 1500);
  place(w, c, 1900, 1500);
  place(w, b, 1100, 500);
  grow(w, b, 1);
  const r = w.robot(b.slots[0]!)!;
  const bc = w.core(b);
  const d = Math.hypot(r.x - bc.x, r.y - bc.y);
  const px = -(r.y - bc.y) / d;
  const py = (r.x - bc.x) / d;
  place(w, a, r.x + px * 34, r.y + py * 34);
  place(w, c, r.x - px * 34, r.y - py * 34);
  a.energy = c.energy = 100;
  steps(w, secToTicks(CONFIG.infect.timeSec) + 3);
  const owners = [a, b, c].filter((p) => p.slots.slice(0, p.followerCount).includes(r.id));
  assert.equal(owners.length, 1);
  assert.notEqual(r.owner, P1);
  assertValid(w);
});

test('core crash: a bigger network crashes a smaller core, which respawns shielded', () => {
  const w = sandbox(2);
  const a = w.players[P0]!;
  const b = w.players[P1]!;
  place(w, a, 1100, 500);
  place(w, b, 400, 1500);
  grow(w, a, 6);
  grow(w, b, 2);
  b.energy = 0;
  a.energy = 0;
  place(w, b, w.core(a).x + 30, w.core(a).y);
  let crashed = false;
  for (let i = 0; i < secToTicks(CONFIG.crash.timeSec) + 10 && !crashed; i++) {
    w.step();
    crashed = w.events.some((e) => e.t === 'crash' && e.victim === P1);
  }
  assert.ok(crashed, 'crash happened');
  assert.equal(b.alive, false);
  assert.equal(b.followerCount, 0);
  assert.ok(w.robots.some((r) => r.role === 'neutral'), 'followers scattered as neutrals');
  steps(w, secToTicks(CONFIG.crash.respawnSec) + 1);
  assert.equal(b.alive, true);
  assert.ok(w.isShielded(b), 'spawn shield');
  assertValid(w);
});

test('core crash: requires a real size advantage', () => {
  const w = sandbox(2);
  const a = w.players[P0]!;
  const b = w.players[P1]!;
  place(w, a, 1100, 500);
  place(w, b, 400, 1500);
  grow(w, a, 4);
  grow(w, b, 2);
  a.energy = 0;
  b.energy = 0;
  place(w, b, w.core(a).x + 30, w.core(a).y);
  steps(w, secToTicks(CONFIG.crash.timeSec) * 2);
  assert.equal(b.alive, true);
  assert.equal(a.alive, true);
});

test('match timing: countdown, fixed duration, then frozen', () => {
  const w = sandbox(2, { countdownSec: 3, durationSec: 10 });
  assert.equal(w.phase, 'countdown');
  steps(w, secToTicks(3));
  assert.equal(w.phase, 'playing');
  steps(w, secToTicks(10) - 1);
  assert.equal(w.phase, 'playing');
  w.step();
  assert.equal(w.phase, 'ended');
  assert.equal(w.timeLeftSec, 0);
  const t = w.tick;
  const h = w.hash();
  steps(w, 30);
  assert.equal(w.tick, t);
  assert.equal(w.hash(), h);
});

test('scoring: ranking by robots with transparent tie-breaks', () => {
  const w = sandbox(4);
  const [p0, p1, p2, p3] = w.players;
  place(w, p0!, 300, 300);
  place(w, p1!, 1900, 300);
  place(w, p2!, 300, 1900);
  place(w, p3!, 1900, 1900);
  grow(w, p3!, 2);
  p1!.stats.peak = 5;
  p2!.stats.peak = 5;
  p2!.stats.converted = 1;
  const ranking = w.getRanking();
  assert.deepEqual(
    ranking.map((r) => r.playerId),
    [3, 2, 1, 0],
  );
  assert.equal(ranking[0]!.robots, 3);
  assert.deepEqual(
    ranking.map((r) => r.rank),
    [1, 2, 3, 4],
  );
});

test('invalid client input is rejected or sanitised', () => {
  const w = sandbox(2);
  assert.equal(w.setInput(99, { mx: 1, my: 0 }), false);
  assert.equal(w.setInput(0, null), false);
  assert.equal(w.setInput(0, 'hack'), false);
  w.setInput(0, { mx: Number.NaN, my: Number.POSITIVE_INFINITY, shield: 'true' });
  const p = w.players[0]!;
  assert.equal(p.input.mx, 0);
  assert.equal(p.input.my, 0);
  assert.equal(p.input.shield, false);
  w.setInput(0, { mx: 1e9, my: 0 });
  assert.ok(Math.hypot(p.input.mx, p.input.my) <= 1 + 1e-9);
  // Speed cannot exceed the server-side limit.
  place(w, p, 300, 1100);
  const x0 = w.core(p).x;
  steps(w, 60);
  assert.ok(w.core(p).x - x0 <= CONFIG.core.baseSpeed * 2 + 1);
});

test('AI substitution: a disconnected player is driven by the AI, then handed back', () => {
  const w = sandbox(2, { initialNeutrals: 20 });
  w.setAIControl(0, true);
  assert.equal(w.setInput(0, { mx: 1, my: 0 }), false);
  const c = w.core(w.players[0]!);
  const x0 = c.x;
  const y0 = c.y;
  steps(w, 90);
  assert.ok(Math.hypot(c.x - x0, c.y - y0) > 20, 'AI moved the core');
  w.setAIControl(0, false);
  assert.equal(w.setInput(0, { mx: 0, my: 1 }), true);
});

test('robots never belong to two players and ownership stays consistent', () => {
  const w = sandbox(2);
  const a = w.players[P0]!;
  grow(w, a, 3);
  for (const r of w.robots) {
    if (r.role === 'follower') assert.notEqual(r.owner, NEUTRAL);
  }
  assertValid(w);
});
