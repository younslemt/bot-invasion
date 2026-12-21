/**
 * Interactive map elements (server-authoritative, deterministic):
 *  - TELEPORT PORTALS: linked pairs chosen per match (seeded); a commander
 *    standing inside channels for a moment (interrupted by damage), then
 *    jumps with its whole army to the exit. Never inside buildings, no
 *    robot is created or lost, per-player cooldown.
 *  - MYSTERY CRATES (common 50 / rare 30 / epic 15 / legendary 5 %),
 *    EVOLUTION CAPSULES (temporary commander boosts) and EMP PICKUPS.
 *    Earned only by reaching them in play. Exclusive: the closest commander
 *    in range on that tick takes it (ties → lower id), so two players can
 *    never receive the same reward.
 *  - EMP: stuns enemy ROBOTS (never commanders) around the collector, with
 *    immunity so it cannot be chained.
 *  - GOLDEN ROBOT ability: while in an army it releases a small EMP pulse
 *    every few seconds.
 * Rewards are deliberately modest so luck never decides a match.
 */
import { CONFIG, secToTicks } from '../shared/config.ts';
import { dist2 } from '../shared/math.ts';
import { BUFFS, NEUTRAL, type BuffId, type Pickup, type PickupKind, type Player, type Portal } from '../shared/types.ts';
import type { World } from './world.ts';
import { cancelHack } from './hacking.ts';
import { addMega } from './mega.ts';

const C = (): typeof CONFIG.chaos => CONFIG.chaos;

// ------------------------------------------------------------------ portals

/** Seeded choice of portal pairs among road spawn points, far apart and away from player spawns. */
export function choosePortals(w: World): Portal[] {
  const P = C().portals;
  const cands = w.map.spawners.filter((s) => w.map.playerSpawns.every((p) => dist2(p.x, p.y, s.x, s.y) > 450 * 450) && w.statics.isFree(s.x, s.y, P.radius));
  const out: Portal[] = [];
  const used: { x: number; y: number }[] = [];
  for (let pair = 0; pair < P.pairs; pair++) {
    for (let tries = 0; tries < 60; tries++) {
      const a = w.rng.pick(cands);
      const b = w.rng.pick(cands);
      if (dist2(a.x, a.y, b.x, b.y) < P.minPairDist ** 2) continue;
      if (used.some((u) => dist2(u.x, u.y, a.x, a.y) < 700 * 700 || dist2(u.x, u.y, b.x, b.y) < 700 * 700)) continue;
      const ia = out.length;
      out.push({ id: ia, x: a.x, y: a.y, exit: ia + 1, pair });
      out.push({ id: ia + 1, x: b.x, y: b.y, exit: ia, pair });
      used.push(a, b);
      break;
    }
  }
  return out;
}

export function portalProgress(w: World, p: Player): number {
  if (p.portalId < 0) return 0;
  return Math.min(1, (w.tick - p.portalStart) / secToTicks(C().portals.channelSec));
}

function stepPortals(w: World): void {
  const P = C().portals;
  for (const p of w.players) {
    if (!p.alive || w.tick < p.portalReadyAt) {
      p.portalId = -1;
      continue;
    }
    const c = w.core(p);
    const here = w.portals.find((q) => dist2(q.x, q.y, c.x, c.y) <= P.radius * P.radius);
    if (!here) {
      p.portalId = -1;
      continue;
    }
    if (p.portalId !== here.id || p.lastDamageTick > p.portalStart) {
      // Start (or restart after being hit): combat interrupts the activation.
      p.portalId = here.id;
      p.portalStart = w.tick;
      continue;
    }
    if (portalProgress(w, p) >= 1) teleport(w, p, here, w.portals[here.exit]!);
  }
}

/** Move a commander and its whole army to the exit portal. Never creates or drops a robot. */
export function teleport(w: World, p: Player, from: Portal, to: Portal): void {
  const P = C().portals;
  const c = w.core(p);
  if (p.hackTarget >= 0) cancelHack(w, p, 'lost');
  // Exit a little toward the map centre so the commander doesn't re-enter the exit portal.
  const a = Math.atan2(w.map.height / 2 - to.y, w.map.width / 2 - to.x);
  const dest = w.freeSpotNear(to.x + Math.cos(a) * P.exitOffset, to.y + Math.sin(a) * P.exitOffset, 24);
  const ox = c.x;
  const oy = c.y;
  for (let i = 0; i < p.followerCount; i++) {
    const u = w.unit(p.followers[i]!)!;
    let rx = u.x - ox;
    let ry = u.y - oy;
    const d = Math.hypot(rx, ry);
    if (d > P.followerSpread) {
      rx *= P.followerSpread / d;
      ry *= P.followerSpread / d;
    }
    const spot = w.freeSpotNear(dest.x + rx, dest.y + ry, 26);
    u.x = u.px = spot.x;
    u.y = u.py = spot.y;
    u.vx = u.vy = 0;
  }
  c.x = c.px = dest.x;
  c.y = c.py = dest.y;
  c.vx = c.vy = 0;
  p.portalId = -1;
  p.portalReadyAt = w.tick + secToTicks(P.cooldownSec);
  p.teleportTick = w.tick;
  w.events.push({ t: 'teleport', player: p.id, x: from.x, y: from.y, tx: dest.x, ty: dest.y, units: p.followerCount });
}

// ------------------------------------------------------------------ buffs

export function buffActive(w: World, p: Player, b: BuffId): boolean {
  return w.tick < (p.buffs[BUFFS.indexOf(b)] ?? 0);
}

export function giveBuff(w: World, p: Player, b: BuffId, sec: number): void {
  const i = BUFFS.indexOf(b);
  // No stacking of multipliers: collecting again only refreshes the timer.
  p.buffs[i] = Math.max(p.buffs[i] ?? 0, w.tick + secToTicks(sec));
}

// ------------------------------------------------------------------ EMP

/** Stun enemy robots (never commanders) around (x, y); immunity prevents chained stuns. */
export function empBlast(w: World, owner: Player, x: number, y: number, r: number, stunSec: number, quietIfNone = false): number {
  const E = C().emp;
  let n = 0;
  w.grid.query(x, y, r, (u) => {
    if (u.role !== 'follower' || !u.active || u.owner === owner.id || u.owner === NEUTRAL) return;
    if (w.tick < u.empImmuneUntil || w.isShielded(w.players[u.owner]!)) return;
    u.stunUntil = Math.max(u.stunUntil, w.tick + secToTicks(stunSec));
    u.empImmuneUntil = w.tick + secToTicks(E.immuneSec);
    n++;
  });
  if (n > 0 || !quietIfNone) w.events.push({ t: 'emp', player: owner.id, x, y, r, n });
  return n;
}

// ------------------------------------------------------------------ pickups

function spot(w: World): { x: number; y: number } {
  // Accessible road points, preferring places no commander is standing on (exploration).
  const sp = w.map.spawners;
  const weights = sp.map((s) => {
    let k = 1;
    for (const p of w.players) {
      if (!p.alive) continue;
      const c = w.core(p);
      if (dist2(c.x, c.y, s.x, s.y) < 380 * 380) k *= 0.2;
    }
    for (const q of w.pickups) if (dist2(q.x, q.y, s.x, s.y) < 500 * 500) k *= 0.1;
    return k;
  });
  const s = w.rng.weighted(sp, weights);
  return w.freeSpotNear(s.x, s.y, 120);
}

function spawnPickup(w: World, kind: PickupKind, rarity: number, life: number): void {
  const at = spot(w);
  const pk: Pickup = { id: ++w.pickupSeq, kind, rarity, x: at.x, y: at.y, expireTick: w.tick + secToTicks(life) };
  w.pickups.push(pk);
  w.events.push({ t: 'pickupSpawn', id: pk.id, kind, rarity, x: pk.x, y: pk.y });
}

export const CRATE_REWARDS: readonly (readonly string[])[] = [
  ['robots2', 'heal', 'energy'],
  ['speed', 'hackBoost', 'shield', 'robots4'],
  ['weapon', 'emp', 'companion', 'rapid'],
  ['overclock', 'robots6'],
];
const CAPSULE_BUFFS: readonly BuffId[] = BUFFS;

export function rollRarity(w: World): number {
  return w.rng.weighted([0, 1, 2, 3], C().crates.rarity as unknown as number[]);
}

/** Apply a crate reward; returns its id (for notifications). */
export function applyCrate(w: World, p: Player, rarity: number, x: number, y: number): string {
  const K = C();
  const reward = w.rng.pick(CRATE_REWARDS[rarity]!);
  const c = w.core(p);
  switch (reward) {
    case 'robots2':
    case 'robots4':
    case 'robots6':
      w.spawnFollowersFor(p, Number(reward.slice(6)), x, y);
      break;
    case 'heal':
      c.hp = Math.min(c.maxHp, c.hp + c.maxHp * 0.5);
      break;
    case 'energy':
      p.energy = Math.min(CONFIG.energy.max, p.energy + 60);
      break;
    case 'shield':
      p.shieldUntil = Math.max(p.shieldUntil, w.tick + secToTicks(3));
      break;
    case 'speed':
    case 'hackBoost':
    case 'rapid':
      giveBuff(w, p, reward, K.buffSec[reward]);
      break;
    case 'weapon':
      p.weaponOverride = w.rng.pick(CONFIG.events.supplyDrop.weapons);
      p.weaponOverrideUntil = w.tick + secToTicks(15);
      w.events.push({ t: 'weaponPickup', player: p.id, weapon: p.weaponOverride });
      break;
    case 'emp':
      empBlast(w, p, c.x, c.y, K.emp.radius, K.emp.stunSec);
      break;
    case 'companion':
      w.spawnFollowersFor(p, 1, x, y, 'soldier');
      w.spawnFollowersFor(p, 1, x, y, 'guardian');
      w.spawnFollowersFor(p, 1, x, y, 'medic');
      break;
    case 'overclock':
      giveBuff(w, p, 'rapid', K.buffSec.overclock);
      giveBuff(w, p, 'overdrive', K.buffSec.overclock);
      giveBuff(w, p, 'speed', K.buffSec.overclock);
      break;
  }
  return reward;
}

function collect(w: World, pk: Pickup, p: Player): void {
  const c = w.core(p);
  let reward: string;
  if (pk.kind === 'crate') reward = applyCrate(w, p, pk.rarity, pk.x, pk.y);
  else if (pk.kind === 'capsule') {
    const b = w.rng.pick(CAPSULE_BUFFS);
    giveBuff(w, p, b, C().buffSec[b]);
    reward = b;
  } else {
    empBlast(w, p, c.x, c.y, C().emp.radius, C().emp.stunSec);
    reward = 'emp';
  }
  p.stats.pickups++;
  addMega(w, p, CONFIG.mega.perPickup);
  w.events.push({ t: 'pickup', player: p.id, kind: pk.kind, rarity: pk.rarity, reward, x: pk.x, y: pk.y });
}

function stepPickups(w: World): void {
  const K = C();
  const R = K.pickupRadius;
  // Exclusive pickup: the closest commander in range on this tick (ties → lowest id).
  for (const pk of w.pickups) {
    let best: Player | null = null;
    let bd = Infinity;
    for (const p of w.players) {
      if (!p.alive) continue;
      const c = w.core(p);
      const d = dist2(c.x, c.y, pk.x, pk.y);
      if (d <= (R + c.radius) ** 2 && d < bd) {
        bd = d;
        best = p;
      }
    }
    if (best) {
      collect(w, pk, best);
      pk.expireTick = -1;
    }
  }
  w.pickups = w.pickups.filter((pk) => pk.expireTick > w.tick);
  if (!w.pickupsEnabled) return;

  // Director: crates, capsules and EMP pickups on seeded timers.
  const play = w.playSec;
  const left = w.timeLeftSec;
  if (left < 6) return;
  if (w.tick >= w.nextCrateTick) {
    const crates = w.pickups.filter((q) => q.kind !== 'capsule').length;
    if (crates < K.crates.maxActive) {
      if (play > K.emp.fromSec && w.rng.chance(K.emp.chance)) spawnPickup(w, 'emp', 2, K.crates.lifeSec);
      else spawnPickup(w, 'crate', rollRarity(w), K.crates.lifeSec);
    }
    w.nextCrateTick = w.tick + secToTicks(w.rng.range(K.crates.gapSec[0], K.crates.gapSec[1]));
  }
  if (w.tick >= w.nextCapsuleTick) {
    if (w.pickups.filter((q) => q.kind === 'capsule').length < K.capsules.maxActive) spawnPickup(w, 'capsule', 1, K.capsules.lifeSec);
    w.nextCapsuleTick = w.tick + secToTicks(w.rng.range(K.capsules.gapSec[0], K.capsules.gapSec[1]));
  }
}

function stepGoldenPulse(w: World): void {
  const G = C().golden;
  const every = secToTicks(G.pulseEverySec);
  for (const u of w.units) {
    if (u.cls !== 'golden' || u.role !== 'follower' || !u.active) continue;
    if ((w.tick + u.id * 7) % every !== 0) continue;
    empBlast(w, w.players[u.owner]!, u.x, u.y, G.pulseRadius, G.pulseStunSec, true);
  }
}

export function stepChaos(w: World): void {
  if (w.portalsEnabled) stepPortals(w);
  if (w.pickups.length || w.pickupsEnabled) stepPickups(w);
  stepGoldenPulse(w);
}
