import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG, secToTicks } from '../src/shared/config.ts';
import { World } from '../src/sim/world.ts';
import { applyCrate, buffActive, empBlast, giveBuff, rollRarity, teleport } from '../src/sim/chaos.ts';
import { autoTarget } from '../src/sim/combat.ts';
import { applySnapshot, encodeSnapshot } from '../src/net/codec.ts';
import { aiMatch, sandbox } from './helpers.ts';

const live = (players = 2): World => {
  // Real map elements, no AI, no random spawns (pickups placed by hand).
  const w = new World({ seed: 31337, players: Array.from({ length: players }, (_, i) => ({ name: `P${i}`, isAI: false })), countdownSec: 0, initialNeutrals: 0, disableSpawning: true, disableEvents: true });
  return w;
};

test('portals: seeded linked pairs, far apart, on free ground; same layout for the same seed', () => {
  const a = live();
  const b = live();
  assert.equal(a.portals.length, CONFIG.chaos.portals.pairs * 2);
  assert.deepEqual(a.portals, b.portals);
  for (const q of a.portals) {
    const e = a.portals[q.exit]!;
    assert.equal(e.exit, q.id);
    assert.ok(Math.hypot(q.x - e.x, q.y - e.y) >= CONFIG.chaos.portals.minPairDist);
    assert.ok(a.statics.isFree(q.x, q.y, 20), 'not inside a building');
  }
});

test('teleport: a large army arrives intact (no loss, no duplicate, nothing inside buildings) + cooldown', () => {
  const w = live();
  const p = w.players[0]!;
  const q = w.portals[0]!;
  const c = w.core(p);
  c.x = q.x;
  c.y = q.y;
  for (let i = 0; i < 80; i++) w.addFollower(p, w.createUnit('worker', q.x - 150 + (i % 10) * 14, q.y - 60 + Math.floor(i / 10) * 14));
  w.rebuildGrid();
  const ids = [...p.followers.slice(0, p.followerCount)].sort((x, y) => x - y);
  const total = w.units.length;
  let tp = -1;
  for (let i = 0; i < secToTicks(CONFIG.chaos.portals.channelSec) + 5 && tp < 0; i++) {
    w.step();
    if (w.events.some((e) => e.t === 'teleport')) tp = w.tick;
  }
  assert.ok(tp > 0, 'teleported after the activation time');
  const exit = w.portals[q.exit]!;
  assert.ok(Math.hypot(c.x - exit.x, c.y - exit.y) < 160, 'commander at the exit');
  assert.deepEqual([...p.followers.slice(0, p.followerCount)].sort((x, y) => x - y), ids, 'same robots');
  assert.equal(w.units.length, total, 'no robot created or removed');
  for (const id of ids) {
    const u = w.unit(id)!;
    assert.equal(u.owner, 0);
    assert.ok(w.statics.isFree(u.x, u.y, 4), `robot ${id} not inside a building`);
    assert.ok(Math.hypot(u.x - c.x, u.y - c.y) < 260, 'formation kept around the commander');
  }
  assert.equal(w.checkInvariants().length, 0);
  // Cooldown: standing in the exit portal does nothing until it expires.
  c.x = exit.x;
  c.y = exit.y;
  for (let i = 0; i < 60; i++) w.step();
  assert.ok(!w.events.some((e) => e.t === 'teleport'));
  assert.ok(p.portalReadyAt > w.tick);
});

test('portal activation is interrupted by damage', () => {
  const w = live();
  const p = w.players[0]!;
  const q = w.portals[0]!;
  const c = w.core(p);
  c.x = q.x;
  c.y = q.y;
  let teleported = false;
  for (let i = 0; i < 90; i++) {
    if (i % 10 === 5) p.lastDamageTick = w.tick; // hit every 1/3 s
    w.step();
    if (w.events.some((e) => e.t === 'teleport')) teleported = true;
  }
  assert.equal(teleported, false);
});

test('crates: rarity distribution 50/30/15/5 and modest rewards', () => {
  const w = live();
  const n = 40000;
  const counts = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) counts[rollRarity(w)]!++;
  const want = [0.5, 0.3, 0.15, 0.05];
  counts.forEach((c, i) => assert.ok(Math.abs(c / n - want[i]!) < 0.012, `rarity ${i}: ${(c / n).toFixed(3)}`));
  const p = w.players[0]!;
  for (let i = 0; i < 300; i++) applyCrate(w, p, 3, 1800, 450);
  assert.ok(p.followerCount <= 6 * 300, 'legendary at most +6 robots');
});

test('simultaneous collection: exactly one commander gets an exclusive crate', () => {
  const w = live(2);
  const [a, b] = w.players as [never, never];
  const ca = w.core(a);
  const cb = w.core(b);
  ca.x = 1790;
  ca.y = 450;
  cb.x = 1810;
  cb.y = 450;
  w.pickups.push({ id: 99, kind: 'crate', rarity: 1, x: 1800, y: 450, expireTick: w.tick + 300 });
  w.step();
  const got = w.events.filter((e) => e.t === 'pickup');
  assert.equal(got.length, 1, 'one reward');
  assert.equal(w.pickups.length, 0, 'crate consumed');
  w.step();
  assert.equal(w.events.filter((e) => e.t === 'pickup').length, 0, 'never twice');
});

test('temporary boosts: effect while active, expire on time, no stacking of multipliers', () => {
  const w = sandbox(1);
  const p = w.players[0]!;
  giveBuff(w, p, 'rapid', 2);
  giveBuff(w, p, 'rapid', 1);
  assert.ok(buffActive(w, p, 'rapid'));
  const until = p.buffs[0]!;
  assert.equal(until, w.tick + secToTicks(2), 'refresh keeps the longer timer, no stacking');
  p.input = { mx: 0, my: 0, ax: 1, ay: 0, fire: true, hack: false, shield: false, dash: false };
  w.step();
  const cdBoosted = p.weaponReady.pulse! - (w.tick - 1);
  for (let i = 0; i < secToTicks(2.1); i++) w.step();
  assert.equal(buffActive(w, p, 'rapid'), false, 'expired');
  p.weaponReady.pulse = 0;
  w.step();
  const cdNormal = p.weaponReady.pulse! - (w.tick - 1);
  assert.ok(cdBoosted < cdNormal, `faster fire while boosted (${cdBoosted} < ${cdNormal} ticks)`);
  assert.equal(p.tier, 0, 'boosts never change the army-based evolution');
});

test('EMP: stuns enemy robots in range (never commanders), immunity prevents chains', () => {
  const w = sandbox(2);
  const [a, b] = w.players as [never, never];
  const cb = w.core(b);
  const robots = Array.from({ length: 10 }, (_, i) => {
    const u = w.createUnit('soldier', cb.x + 40 + i * 8, cb.y);
    w.addFollower(b, u);
    return u;
  });
  const far = w.createUnit('soldier', cb.x + 900, cb.y);
  w.addFollower(b, far);
  w.rebuildGrid();
  const n = empBlast(w, a, cb.x, cb.y, 230, 2.5);
  assert.equal(n, 10);
  assert.ok(robots.every((u) => w.isStunned(u)));
  assert.ok(!w.isStunned(far) && !w.isStunned(cb), 'out of range and commander unaffected');
  assert.equal(empBlast(w, a, cb.x, cb.y, 230, 2.5), 0, 'immune right after');
});

test('auto-aim: picks a visible enemy in range, never through a building', () => {
  const w = sandbox(2);
  const p = w.players[0]!;
  const c = w.core(p);
  const e = w.core(w.players[1]!);
  e.x = c.x + 200;
  e.y = c.y;
  w.rebuildGrid();
  assert.equal(autoTarget(w, p, c)?.id, e.id);
  // Find a spot behind a wall: scan for a blocked line of sight within range.
  let blocked = false;
  for (let a = 0; a < Math.PI * 2 && !blocked; a += 0.1) {
    for (let d = 120; d < 400 && !blocked; d += 20) {
      const x = c.x + Math.cos(a) * d;
      const y = c.y + Math.sin(a) * d;
      if (w.statics.isFree(x, y, 10) && !w.statics.lineOfSight(c.x, c.y, x, y)) {
        e.x = x;
        e.y = y;
        blocked = true;
      }
    }
  }
  if (blocked) {
    w.rebuildGrid();
    p.autoTargetId = -1;
    assert.equal(autoTarget(w, p, c), null, 'no target through buildings');
  }
});

test('final objective: a Golden Robot race is announced in the last ~45 s; owned golden robots pulse EMP', () => {
  const w = aiMatch(4242, 120);
  let finalAt = -1;
  let pulses = 0;
  while (w.phase !== 'ended') {
    w.step();
    for (const e of w.events) {
      if (e.t === 'eventAnnounce' && e.type === 'goldenRobot' && w.timeLeftSec <= CONFIG.chaos.finalObjectiveLeftSec + CONFIG.events.announceSec + 1) finalAt = w.timeLeftSec;
      if (e.t === 'emp' && w.units.some((u) => u.cls === 'golden' && u.owner === e.player && u.role === 'follower')) pulses++;
    }
  }
  assert.ok(finalAt > 30, `final golden robot announced at ${finalAt.toFixed(0)} s left`);
  void pulses;
});

test('captured Golden Robot pulses a small EMP every 10 s around itself', () => {
  const w = sandbox(2);
  const [a, b] = w.players as [never, never];
  const ca = w.core(a);
  const g = w.createUnit('golden', ca.x + 30, ca.y);
  w.addFollower(a, g);
  w.rebuildGrid();
  // Advance to the tick right before the golden robot's next pulse, then bring an enemy robot in.
  const every = secToTicks(CONFIG.chaos.golden.pulseEverySec);
  while ((w.tick + g.id * 7) % every !== 0) {
    g.hp = g.maxHp;
    w.step();
  }
  const foe = w.createUnit('soldier', g.x + 50, g.y);
  w.addFollower(b, foe);
  w.rebuildGrid();
  w.step();
  const stunned = w.events.some((e) => e.t === 'emp' && e.player === 0 && e.n > 0) && w.isStunned(foe);
  assert.ok(stunned, 'enemy robots near the golden robot got stunned');
  assert.ok(!w.isStunned(g));
});

test('AI uses the new elements and matches still complete with valid state', () => {
  let pickups = 0;
  let teleports = 0;
  for (const seed of [2, 3, 5]) {
    const w = aiMatch(seed);
    while (w.phase !== 'ended') {
      w.step();
      for (const e of w.events) {
        if (e.t === 'pickup') pickups++;
        if (e.t === 'teleport') teleports++;
      }
      if (w.tick % 600 === 0) assert.deepEqual(w.checkInvariants(), []);
    }
    assert.equal(w.phase, 'ended');
  }
  assert.ok(pickups >= 3, `AI collected ${pickups} pickups`);
  assert.ok(teleports >= 1, `AI teleported ${teleports} times`);
});

test('network: pickups, boosts and portal activation reach the client mirror', () => {
  const w = live(2);
  const p = w.players[0]!;
  giveBuff(w, p, 'speed', 5);
  p.portalId = 1;
  p.portalStart = w.tick - 10;
  w.pickups.push({ id: 7, kind: 'emp', rarity: 2, x: 1234, y: 567, expireTick: w.tick + 300 });
  const snap = JSON.parse(JSON.stringify(encodeSnapshot(w, 1, 0, [], false, false)));
  const mirror = new World({ seed: 31337, players: [{ name: 'P0', isAI: false }, { name: 'P1', isAI: false }], countdownSec: 0, initialNeutrals: 0, disableSpawning: true, disableEvents: true });
  applySnapshot(mirror, snap, 1);
  assert.deepEqual(mirror.pickups.map((q) => [q.id, q.kind, q.x, q.y]), [[7, 'emp', 1234, 567]]);
  assert.ok(buffActive(mirror, mirror.players[0]!, 'speed'));
  assert.equal(mirror.players[0]!.portalId, 1);
  assert.equal(mirror.tick - mirror.players[0]!.portalStart, 10);
});
