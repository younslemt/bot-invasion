import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG, DT, secToTicks } from '../src/shared/config.ts';
import { hackTimeSec, convert } from '../src/sim/hacking.ts';
import { damageUnit } from '../src/sim/combat.ts';
import { snapshot } from '../src/sim/snapshot.ts';
import { AVENUE, assertValid, frozenUnit, grow, input, place, sandbox, steps } from './helpers.ts';

const A = AVENUE;

// ------------------------------------------------------------------ movement & aiming

test('movement: free 360° analog movement with bounded speed', () => {
  const w = sandbox(1);
  const p = w.players[0]!;
  for (const [mx, my] of [
    [1, 0],
    [0, 1],
    [-0.7071, -0.7071],
    [0.7071, -0.7071],
  ] as const) {
    place(w, p, A.x, A.y + 100);
    w.setInput(0, input({ mx, my }));
    steps(w, 30);
    const c = w.core(p);
    const dx = c.x - A.x;
    const dy = c.y - (A.y + 100);
    const d = Math.hypot(dx, dy);
    assert.ok(d > 100, `moved (${mx},${my})`);
    assert.ok(Math.abs(Math.atan2(dy, dx) - Math.atan2(my, mx)) < 0.15, 'direction respected');
    assert.ok(d <= CONFIG.commander.baseSpeed * CONFIG.tiers[0]!.speedMult * 1.0 + 1, 'speed bounded');
  }
  // Half deflection = slower (analog).
  place(w, p, A.x, A.y);
  w.setInput(0, input({ mx: 0.5 }));
  steps(w, 30);
  assert.ok(w.core(p).x - A.x < CONFIG.commander.baseSpeed * 0.6);
});

test('movement: commanders cannot walk through buildings', () => {
  const w = sandbox(1);
  const p = w.players[0]!;
  const b = w.map.solids.find((s) => s.style === 'factory')!;
  place(w, p, b.x - 60, b.y + b.h / 2);
  w.setInput(0, input({ mx: 1 }));
  steps(w, 90);
  assert.ok(w.core(p).x <= b.x - w.core(p).radius + 0.5, 'stopped at the wall');
});

test('aiming is independent from movement', () => {
  const w = sandbox(1);
  const p = w.players[0]!;
  place(w, p, A.x, A.y);
  w.setInput(0, input({ mx: 1, ay: -1, fire: true }));
  w.step();
  const pr = w.projectiles.find((q) => q.active)!;
  assert.ok(pr, 'a projectile was fired');
  assert.ok(pr.vy < -800 && Math.abs(pr.vx) < 60, 'bolt flies north while moving east');
  assert.ok(w.core(p).vx > 0, 'commander moving east');
});

test('dash: burst of speed with cost and cooldown', () => {
  const w = sandbox(1);
  const p = w.players[0]!;
  place(w, p, A.x, A.y);
  p.energy = 100;
  w.setInput(0, input({ my: 1, dash: true }));
  steps(w, 6);
  assert.ok(w.core(p).y - A.y > 90, 'dashed forward');
  assert.ok(p.energy < 100 - CONFIG.dash.cost + 2);
  w.setInput(0, input({ dash: false }));
  w.step();
  w.setInput(0, input({ dash: true }));
  w.step();
  assert.ok(w.events.some((e) => e.t === 'denied' && e.what === 'dash' && e.reason === 'cooldown'));
});

// ------------------------------------------------------------------ combat

test('shooting deals real damage and destroys enemy robots', () => {
  const w = sandbox(2);
  const [a, b] = w.players as [typeof w.players[0], typeof w.players[0]];
  place(w, a!, A.x, A.y);
  place(w, b!, A.x + 900, A.y + 900);
  const target = frozenUnit(w, b!, A.x, A.y - 200);
  w.setInput(0, input({ ay: -1, fire: true }));
  steps(w, 6);
  assert.ok(target.hp < target.maxHp, 'damaged');
  steps(w, 60);
  assert.ok(!target.active || target.role === 'neutral', 'destroyed (or salvaged as a neutral wreck)');
  assert.equal(b!.followerCount, 0);
  assert.equal(a!.stats.destroyed, 1);
  assert.equal(b!.stats.lost, 1);
  assertValid(w);
});

test('projectiles are stopped by buildings', () => {
  const w = sandbox(2);
  const a = w.players[0]!;
  const b = w.players[1]!;
  const s = w.map.solids.find((x) => x.style === 'factory')!;
  place(w, a, s.x - 60, s.y + s.h / 2);
  place(w, b, 3400, 2400);
  const target = frozenUnit(w, b, s.x + s.w + 60, s.y + s.h / 2);
  w.setInput(0, input({ ax: 1, fire: true }));
  let wallHits = 0;
  steps(w, 60, () => {
    wallHits += w.events.filter((e) => e.t === 'impact' && !e.unitHit).length;
  });
  assert.equal(target.hp, target.maxHp, 'no damage through the wall');
  assert.ok(wallHits > 0, 'impacts on the wall');
});

test('no friendly fire; neutrals are never damaged', () => {
  const w = sandbox(1);
  const p = w.players[0]!;
  place(w, p, A.x, A.y);
  const mine = frozenUnit(w, p, A.x, A.y - 120);
  const neutral = w.createUnit('worker', A.x, A.y - 200);
  neutral.stunUntil = 1e9;
  w.setInput(0, input({ ay: -1, fire: true }));
  steps(w, 40);
  assert.equal(mine.hp, mine.maxHp);
  assert.equal(neutral.hp, neutral.maxHp);
});

test('shield blocks damage; guardians reduce it', () => {
  const w = sandbox(2);
  const a = w.players[0]!;
  const b = w.players[1]!;
  place(w, a, A.x, A.y);
  place(w, b, A.x + 600, A.y + 600);
  const t1 = frozenUnit(w, b, 600, 1300);
  b.energy = 100;
  w.setInput(1, input({ shield: true }));
  w.step();
  assert.ok(w.isShielded(b));
  damageUnit(w, t1, 20, 0);
  assert.equal(t1.hp, t1.maxHp, 'shielded');
  b.shieldUntil = 0;
  damageUnit(w, t1, 20, 0);
  const plain = t1.maxHp - t1.hp;
  const t2 = frozenUnit(w, b, 600, 1400);
  frozenUnit(w, b, 610, 1420, 'guardian');
  frozenUnit(w, b, 590, 1420, 'guardian');
  w.rebuildGrid();
  damageUnit(w, t2, 20, 0);
  assert.ok(t2.maxHp - t2.hp < plain, 'guardian cover reduces damage');
});

test('soldiers fire autonomously; medics repair; EMP stuns', () => {
  const w = sandbox(2);
  const a = w.players[0]!;
  const b = w.players[1]!;
  place(w, a, A.x, A.y);
  place(w, b, 3300, 2400);
  const soldier = frozenUnit(w, a, A.x, A.y + 40, 'soldier');
  soldier.stunUntil = 0;
  const enemy = frozenUnit(w, b, A.x, A.y + 220);
  steps(w, 40);
  assert.ok(enemy.hp < enemy.maxHp, 'soldier shot the enemy without player input');
  const medicTarget = frozenUnit(w, a, A.x + 40, A.y - 40);
  medicTarget.hp = 5;
  const medic = frozenUnit(w, a, A.x + 60, A.y - 40, 'medic');
  medic.stunUntil = 0;
  steps(w, 45);
  assert.ok(medicTarget.hp > 5, 'medic repaired an ally');
  // EMP weapon via supply override.
  a.weaponOverride = 'emp';
  a.weaponOverrideUntil = w.tick + 300;
  place(w, b, A.x + 20, A.y - 270);
  const e2 = frozenUnit(w, b, A.x, A.y - 250, 'guardian');
  e2.stunUntil = 0;
  let stunned = false;
  w.setInput(0, input({ ay: -1, fire: true }));
  steps(w, 25, () => {
    stunned ||= w.isStunned(e2) || w.isStunned(w.core(b));
  });
  assert.ok(stunned, 'EMP stunned enemy units');
});

test('commander destruction: half the army scatters, respawn with spawn shield', () => {
  const w = sandbox(2);
  const a = w.players[0]!;
  const b = w.players[1]!;
  place(w, a, A.x, A.y);
  place(w, b, 600, 1300);
  grow(w, b, 10);
  const c = w.core(b);
  damageUnit(w, c, 10_000, 0);
  assert.equal(b.alive, false);
  assert.equal(b.followerCount, 10 - Math.floor(10 * CONFIG.commander.deathLossFraction));
  assert.equal(a.stats.kills, 1);
  assert.equal(w.units.filter((u) => u.role === "neutral").length, Math.floor(10 * CONFIG.commander.deathLossFraction));
  steps(w, secToTicks(CONFIG.commander.respawnSec) + 1);
  assert.equal(b.alive, true);
  assert.ok(w.isShielded(b));
  assert.equal(w.core(b).hp, w.core(b).maxHp);
  assertValid(w);
});

// ------------------------------------------------------------------ hacking

function hackSetup(cls: 'worker' | 'guardian' = 'worker') {
  const w = sandbox(2);
  const a = w.players[0]!;
  const b = w.players[1]!;
  place(w, a, A.x, A.y);
  place(w, b, 3300, 2400);
  const t = frozenUnit(w, b, A.x, A.y - 160, cls);
  t.stunUntil = 0;
  t.vx = t.vy = 0;
  a.energy = 100;
  return { w, a, b, t };
}

test('hack: steals an enemy robot with visible progress, cost and immunity', () => {
  const { w, a, b, t } = hackSetup();
  t.stunUntil = 1e9; // keep it in place
  w.setInput(0, input({ ay: -1, hack: true }));
  w.step();
  assert.equal(a.hackTarget, t.id);
  assert.ok(w.events.some((e) => e.t === 'hackStart'));
  let done = false;
  for (let i = 0; i < 120 && !done; i++) {
    w.setInput(0, input({ ay: -1, hack: true }));
    w.step();
    done = w.events.some((e) => e.t === 'hackSuccess');
  }
  assert.ok(done, 'hack completed');
  assert.equal(t.owner, 0);
  assert.equal(b.followerCount, 0);
  assert.equal(a.stats.stolen, 1);
  assert.ok(t.immuneUntil > w.tick);
  assert.ok(a.energy <= 100 - CONFIG.hack.cost + 10);
  assertValid(w);
});

test('hack: needs a target in range and line of sight', () => {
  const w = sandbox(2);
  const a = w.players[0]!;
  const b = w.players[1]!;
  // Commander and target in a dense-block alley with a crate in between.
  const crate = w.map.solids.find((s) => s.style === 'crate' && s.x > 400 && s.x < 700 && s.y < 700)!;
  const cx = crate.x + crate.w / 2;
  place(w, a, cx, crate.y - 110);
  place(w, b, 3300, 2400);
  frozenUnit(w, b, cx, crate.y + crate.h + 100);
  a.energy = 100;
  w.setInput(0, input({ ay: 1, hack: true }));
  w.step();
  assert.equal(a.hackTarget, -1);
  assert.ok(w.events.some((e) => e.t === 'denied' && e.what === 'hack' && e.reason === 'target'));
});

test('hack: taking damage interferes; shield on the defender cancels', () => {
  const { w, a, b, t } = hackSetup();
  t.stunUntil = 1e9;
  w.setInput(0, input({ ay: -1, hack: true }));
  steps(w, 10);
  const before = a.hackProgress;
  assert.ok(before > 0);
  damageUnit(w, w.core(a), 25, 1);
  assert.ok(a.hackProgress < before || a.hackTarget === -1, 'progress pushed back');
  // Restart and let the defender shield.
  a.hackReadyAt = 0;
  w.setInput(0, input({ ay: -1, hack: false }));
  w.step();
  w.setInput(0, input({ ay: -1, hack: true }));
  steps(w, 5);
  b.energy = 100;
  w.setInput(1, input({ shield: true }));
  steps(w, 3);
  assert.equal(a.hackTarget, -1);
  assert.equal(t.owner, 1);
  assert.ok(b.stats.defenses >= 1);
});

test('hack difficulty depends on class, health, hackers and guardians', () => {
  const { w, a, b, t } = hackSetup();
  const base = hackTimeSec(w, a, t);
  const g = frozenUnit(w, b, 3000, 2000, 'guardian');
  g.stunUntil = 0;
  assert.ok(hackTimeSec(w, a, g) > base * 1.5, 'guardians are harder');
  t.hp = t.maxHp * 0.2;
  assert.ok(hackTimeSec(w, a, t) < base * 0.7, 'damaged robots are easier');
  t.hp = t.maxHp;
  frozenUnit(w, a, A.x + 30, A.y, 'hacker');
  frozenUnit(w, a, A.x - 30, A.y, 'hacker');
  w.rebuildGrid();
  assert.ok(hackTimeSec(w, a, t) < base * 0.85, 'hackers help');
  frozenUnit(w, b, t.x + 20, t.y, 'guardian');
  w.rebuildGrid();
  const guarded = hackTimeSec(w, a, t);
  assert.ok(guarded > base * 0.85, 'defending guardians resist');
  w.overload = true;
  assert.ok(hackTimeSec(w, a, t) < guarded * 0.7, 'overload makes last-second hacks faster');
});

test('chain hacking is bounded by size, energy, cooldown and guardians', () => {
  const w = sandbox(2);
  const a = w.players[0]!;
  const b = w.players[1]!;
  place(w, a, A.x, A.y);
  place(w, b, 600, 1300);
  grow(w, b, 40, 'worker', 60);
  a.energy = 100;
  const t = w.unit(b.followers[0]!)!;
  // Make a fan of children relaying through t.
  for (let i = 1; i < 6; i++) {
    const u = w.unit(b.followers[i]!)!;
    u.link = t.id;
    u.x = t.x + 10 * i;
    u.y = t.y;
  }
  const before = b.followerCount;
  const chained = convert(w, t, a);
  const lost = before - b.followerCount;
  assert.ok(chained >= 1 && chained <= CONFIG.chain.maxTotal, `chain ${chained}`);
  assert.equal(lost, 1 + chained);
  assert.ok(a.chainReadyAt > w.tick);
  // Within cooldown: single robot only.
  const t2 = w.unit(b.followers[0]!)!;
  const b2 = b.followerCount;
  convert(w, t2, a);
  assert.equal(b2 - b.followerCount, 1);
  // Without energy: chained robots drop to neutral.
  a.chainReadyAt = 0;
  a.energy = 0;
  const t3 = w.unit(b.followers[0]!)!;
  for (let i = 1; i < 4; i++) {
    const u = w.unit(b.followers[i]!)!;
    u.link = t3.id;
    u.x = t3.x + 8 * i;
    u.y = t3.y;
  }
  const neutralsBefore = w.units.filter((u) => u.role === 'neutral').length;
  const ch3 = convert(w, t3, a);
  assert.equal(w.units.filter((u) => u.role === 'neutral').length - neutralsBefore, ch3);
  assert.ok(a.energy >= 0);
  assertValid(w);
});

test('golden robot cannot be recruited by proximity, only hacked', () => {
  const w = sandbox(1);
  const a = w.players[0]!;
  place(w, a, A.x, A.y);
  const g = w.createUnit('golden', A.x + 30, A.y);
  g.stunUntil = 1e9;
  steps(w, 30);
  assert.equal(g.role, 'neutral');
  a.energy = 100;
  w.setInput(0, input({ ax: 1, hack: true }));
  steps(w, secToTicks(CONFIG.hack.goldenTimeSec) + 10);
  assert.equal(g.owner, 0);
});

// ------------------------------------------------------------------ evolution

test('evolution: tiers rise with army size, fall with hysteresis and delay', () => {
  const w = sandbox(1);
  const p = w.players[0]!;
  place(w, p, A.x, A.y);
  const hp0 = w.core(p).maxHp;
  grow(w, p, 5);
  w.step();
  assert.equal(p.tier, 1);
  assert.ok(w.core(p).maxHp > hp0, 'more hull');
  grow(w, p, 5);
  w.step();
  assert.equal(p.tier, 2);
  assert.deepEqual(w.weaponsOf(p), ['twin']);
  assert.equal(w.units.filter((u) => u.owner === 0 && u.armed).length, CONFIG.tiers[2]!.armedEscorts);
  // Hovering right under the threshold (within hysteresis) does not downgrade.
  const drop = (n: number): void => {
    for (let i = 0; i < n; i++) {
      const u = w.unit(p.followers[p.followerCount - 1]!)!;
      w.removeFollower(p, u);
      u.role = 'dead';
      u.active = false;
    }
  };
  drop(1);
  steps(w, secToTicks(CONFIG.tierDownDelaySec) + 5);
  assert.equal(p.tier, 2, 'hysteresis holds');
  drop(3);
  w.step();
  assert.equal(p.tier, 2, 'downgrade waits for the delay');
  steps(w, secToTicks(CONFIG.tierDownDelaySec) + 2);
  assert.equal(p.tier, 1);
  assert.ok(w.events.length >= 0);
  assertValid(w);
});

test('evolution: every tier is defined with growing hull and a weapon set', () => {
  const tiers = CONFIG.tiers;
  assert.equal(tiers.length, 8);
  for (let i = 1; i < tiers.length; i++) {
    assert.ok(tiers[i]!.min > tiers[i - 1]!.min);
    assert.ok(tiers[i]!.hp > tiers[i - 1]!.hp);
    assert.ok(tiers[i]!.hp / tiers[i - 1]!.hp < 1.25, 'no exponential growth');
    assert.ok(tiers[i]!.weapons.length >= tiers[i - 1]!.weapons.length);
  }
  assert.ok(tiers[0]!.speedMult > tiers[7]!.speedMult, 'small commanders are faster');
});

// ------------------------------------------------------------------ buildings

test('buildings: capture, contest, neutralise and rewards', () => {
  const w = sandbox(2, { disableBuildings: false });
  const a = w.players[0]!;
  const b = w.players[1]!;
  const factory = w.buildings.find((x) => x.type === 'factory')!;
  place(w, a, factory.zx, factory.zy);
  place(w, b, 3300, 2400);
  steps(w, secToTicks(CONFIG.buildings.captureSec) + 2);
  assert.equal(factory.owner, 0);
  assert.equal(a.stats.buildingsCaptured, 1);
  // Factory produces followers over time.
  steps(w, secToTicks(CONFIG.buildings.factory.intervalSec) + 2);
  assert.ok(a.followerCount >= 1, 'factory produced a robot');
  // Contested: both commanders in the zone → no change.
  place(w, b, factory.zx + 30, factory.zy);
  const lvl = factory.level;
  steps(w, 30);
  assert.ok(factory.contested);
  assert.equal(factory.level, lvl);
  assert.equal(factory.owner, 0);
  // B alone neutralises then captures.
  place(w, a, 3300, 2400);
  steps(w, secToTicks(CONFIG.buildings.neutraliseSec + CONFIG.buildings.captureSec) + 10);
  assert.equal(factory.owner, 1);
  // Power station adds energy; repair station heals.
  const power = w.buildings.find((x) => x.type === 'power')!;
  power.owner = 0;
  power.level = 1;
  a.energy = 0;
  place(w, a, 3300, 2400);
  steps(w, 30);
  assert.ok(a.energy > (CONFIG.energy.regenPerSec + CONFIG.buildings.power.energyBonusPerSec) * 0.9 - 0.5);
  const repair = w.buildings.find((x) => x.type === 'repair')!;
  repair.owner = 0;
  repair.level = 1;
  place(w, a, repair.zx, repair.zy);
  w.core(a).hp = 20;
  a.lastDamageTick = w.tick;
  steps(w, 30);
  assert.ok(w.core(a).hp > 20 + CONFIG.buildings.repair.healPerSec * 0.8);
  assertValid(w);
});

// ------------------------------------------------------------------ events

function forceEvent(w: ReturnType<typeof sandbox>, type: 'supplyDrop' | 'goldenRobot' | 'dataHeist' | 'bountyHunt', x: number, y: number, targetId = -1) {
  w.arenaEvent = {
    id: 99,
    type,
    x,
    y,
    phase: 'announce',
    announceTick: w.tick,
    startTick: w.tick + 1,
    endTick: w.tick + 1 + secToTicks(30),
    winner: -1,
    targetId,
    capturer: -1,
    progress: 0,
    contested: false,
    weapon: null,
    buildingId: -1,
  };
}

test('events: supply drop gives a temporary special weapon to the first commander', () => {
  const w = sandbox(2, { disableEvents: false });
  const a = w.players[0]!;
  place(w, a, A.x, A.y);
  place(w, w.players[1]!, 3300, 2400);
  w.nextEventTick = Infinity;
  forceEvent(w, 'supplyDrop', A.x + 10, A.y);
  steps(w, 3);
  assert.ok(a.weaponOverride !== null);
  assert.equal(a.stats.eventsWon, 1);
  assert.equal(w.arenaEvent, null);
  assert.ok(w.weaponsOf(a).includes(a.weaponOverride!));
});

test('events: data heist must be held alone; reward = robots', () => {
  const w = sandbox(2, { disableEvents: false });
  const a = w.players[0]!;
  const b = w.players[1]!;
  w.nextEventTick = Infinity;
  const term = w.map.terminal;
  place(w, a, term.x, term.y);
  place(w, b, term.x + 40, term.y);
  forceEvent(w, 'dataHeist', term.x, term.y);
  steps(w, 60);
  assert.equal(w.arenaEvent?.progress ?? 0, 0, 'contested: no progress');
  place(w, b, 3300, 2400);
  steps(w, secToTicks(CONFIG.events.dataHeist.captureSec) + 5);
  assert.equal(a.stats.eventsWon, 1);
  assert.equal(a.followerCount, CONFIG.events.dataHeist.rewardRobots);
});

test('events: bounty hunt rewards whoever destroys the marked leader', () => {
  const w = sandbox(2, { disableEvents: false });
  const a = w.players[0]!;
  const b = w.players[1]!;
  w.nextEventTick = Infinity;
  place(w, a, A.x, A.y);
  place(w, b, 600, 1300);
  forceEvent(w, 'bountyHunt', 600, 1300, 1);
  steps(w, 2);
  assert.ok(b.bounty);
  damageUnit(w, w.core(b), 10_000, 0);
  assert.equal(a.stats.eventsWon, 1);
  assert.equal(a.followerCount, CONFIG.events.bountyHunt.rewardRobots);
  assert.equal(b.bounty, false);
});

// ------------------------------------------------------------------ match, scoring, input, sync

test('match timing: countdown, 3-minute default, final assault, overload, then frozen', () => {
  assert.equal(CONFIG.match.durationSec, 180);
  const w = sandbox(2, { countdownSec: 3, durationSec: 70 });
  assert.equal(w.phase, 'countdown');
  steps(w, secToTicks(3));
  assert.equal(w.phase, 'playing');
  let finalAssault = false;
  let overload = false;
  let countdown = 0;
  steps(w, secToTicks(70), () => {
    finalAssault ||= w.events.some((e) => e.t === 'finalAssault');
    overload ||= w.events.some((e) => e.t === 'overload');
    countdown += w.events.filter((e) => e.t === 'finalCountdown').length;
  });
  assert.equal(w.phase, 'ended');
  assert.ok(finalAssault && w.finalAssault);
  assert.ok(overload && w.overload, 'overload phase in the last seconds');
  assert.ok(countdown >= 9);
  const h = w.hash();
  steps(w, 30);
  assert.equal(w.hash(), h);
});

test('scoring: ranking by active robots with transparent tie-breaks', () => {
  const w = sandbox(4);
  const [p0, p1, p2, p3] = w.players;
  grow(w, p3!, 2);
  p1!.stats.peak = 5;
  p2!.stats.peak = 5;
  p2!.stats.stolen = 1;
  assert.deepEqual(
    w.getRanking().map((r) => r.playerId),
    [3, 2, 1, 0],
  );
  assert.equal(w.getRanking()[0]!.robots, 3);
  void p0;
});

test('invalid client input is rejected or sanitised', () => {
  const w = sandbox(2);
  assert.equal(w.setInput(99, input()), false);
  assert.equal(w.setInput(0, null), false);
  assert.equal(w.setInput(0, 'hack'), false);
  w.setInput(0, { mx: Number.NaN, my: Number.POSITIVE_INFINITY, ax: 'x', ay: 1e12, fire: 'true', hack: 1 });
  const p = w.players[0]!;
  assert.equal(p.input.mx, 0);
  assert.equal(p.input.my, 0);
  assert.equal(p.input.fire, false);
  assert.equal(p.input.hack, false);
  assert.ok(Math.hypot(p.input.ax, p.input.ay) <= 1 + 1e-9);
  w.setInput(0, input({ mx: 1e9 }));
  assert.ok(Math.hypot(p.input.mx, p.input.my) <= 1 + 1e-9);
  // Fire-rate cannot be exceeded by spamming input.
  place(w, p, A.x, A.y);
  for (let i = 0; i < 30; i++) {
    w.setInput(0, input({ ay: -1, fire: i % 2 === 0 }));
    w.step();
  }
  const shots = w.projectiles.filter((q) => q.active || q.dieTick > 0).length;
  assert.ok(shots <= Math.ceil(30 / secToTicks(CONFIG.weapons.pulse.cooldownSec)) + 1);
});

test('AI substitution: a disconnected player is driven by the AI, then handed back', () => {
  const w = sandbox(2, { initialNeutrals: 20 });
  w.setAIControl(0, true);
  assert.equal(w.setInput(0, input({ mx: 1 })), false);
  const c = w.core(w.players[0]!);
  const x0 = c.x;
  const y0 = c.y;
  steps(w, 120);
  assert.ok(Math.hypot(c.x - x0, c.y - y0) > 30, 'AI moved the commander');
  w.setAIControl(0, false);
  assert.equal(w.setInput(0, input({ my: 1 })), true);
});

test('snapshot: serialisable, compact, consistent with the world', () => {
  const w = sandbox(3, { initialNeutrals: 30, disableBuildings: false, disableEvents: false });
  steps(w, 60);
  const s = snapshot(w);
  const json = JSON.stringify(s);
  const back = JSON.parse(json);
  assert.deepEqual(back, s);
  assert.equal(s.units.length, w.units.filter((u) => u.active).length);
  assert.equal(s.buildings.length, w.buildings.length);
  assert.ok(json.length < 20000, `snapshot ${json.length} bytes`);
  void DT;
});
