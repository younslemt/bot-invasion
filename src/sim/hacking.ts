/**
 * Hacking — the identity of BOT INVASION (fictional game mechanic).
 *
 * HACK picks a valid enemy robot (range, line of sight, not immune, owner not
 * shielded), pays part of the energy cost and starts a visible channel. The
 * channel duration depends on the target's class and remaining health, the
 * attacker's tier and nearby Hacker robots, the defender's Guardians and
 * network size, and EMP. Taking damage pushes progress back; losing range or
 * line of sight cancels. Success transfers ownership, grants immunity and may
 * chain to a few linked robots (bounded by energy, resistance, distance,
 * cooldown and network structure).
 */
import { CONFIG, DT, secToTicks } from '../shared/config.ts';
import { angleDiff, dist2 } from '../shared/math.ts';
import { NEUTRAL, type Player, type Unit } from '../shared/types.ts';
import { buffActive } from './chaos.ts';
import type { World } from './world.ts';
import { DIFFICULTY_PROFILES } from '../ai/difficulty.ts';
import { addMega } from './mega.ts';

export function stepHacking(w: World): void {
  for (const p of w.players) {
    const edge = p.input.hack && !p.prevHack;
    p.prevHack = p.input.hack;
    if (!p.alive) continue;
    if (edge && p.hackTarget < 0) startHack(w, p);
    if (p.hackTarget >= 0) progressHack(w, p);
  }
}

export function hackRange(w: World, p: Player): number {
  return CONFIG.hack.range + w.tierSpec(p).hackRangeBonus;
}

export function isHackable(w: World, p: Player, u: Unit): boolean {
  if (!u.active || w.tick < u.immuneUntil) return false;
  if (u.role === 'neutral') return u.cls === 'golden';
  if (u.role !== 'follower' || u.owner === p.id || u.owner === NEUTRAL) return false;
  return !w.isShielded(w.players[u.owner]!);
}

/** Best target: close, in front of the aim, preferably damaged, always in line of sight. */
export function pickHackTarget(w: World, p: Player): Unit | null {
  const c = w.core(p);
  const range = hackRange(w, p);
  let best: Unit | null = null;
  let bs = Infinity;
  w.grid.query(c.x, c.y, range, (u, d2) => {
    if (!isHackable(w, p, u)) return;
    const d = Math.sqrt(d2);
    // Aiming steers the choice; without a recent aim (thumb on the HACK button only),
    // the closest, most damaged robot wins — no precision needed on a phone.
    const angW = w.tick - p.lastAimTick < secToTicks(0.4) ? 0.6 : 0.12;
    const ang = Math.abs(angleDiff(p.aimAngle, Math.atan2(u.y - c.y, u.x - c.x)));
    const s = d / range + ang * angW + (u.hp / u.maxHp) * 0.35 - (u.cls === 'golden' ? 1 : 0);
    if (s < bs && w.statics.lineOfSight(c.x, c.y, u.x, u.y)) {
      bs = s;
      best = u;
    }
  });
  return best;
}

function startHack(w: World, p: Player): void {
  if (w.tick < p.hackReadyAt) {
    w.events.push({ t: 'denied', player: p.id, what: 'hack', reason: 'cooldown' });
    return;
  }
  const t = pickHackTarget(w, p);
  if (!t) {
    w.events.push({ t: 'denied', player: p.id, what: 'hack', reason: 'target' });
    return;
  }
  if (p.energy < CONFIG.hack.cost) {
    w.events.push({ t: 'denied', player: p.id, what: 'hack', reason: 'energy' });
    return;
  }
  w.spend(p, CONFIG.hack.cost * CONFIG.hack.startCostFrac);
  p.hackTarget = t.id;
  p.hackProgress = 0;
  p.hackLostTicks = 0;
  w.events.push({ t: 'hackStart', player: p.id, target: t.id });
}

/** Seconds to complete a hack on target t right now. */
export function hackTimeSec(w: World, p: Player, t: Unit): number {
  const h = CONFIG.hack;
  const c = w.core(p);
  let hackers = 0;
  w.grid.query(c.x, c.y, CONFIG.hackerUnit.radius, (u) => {
    if (u.owner === p.id && u.cls === 'hacker' && u.role === 'follower') hackers++;
  });
  const hackerBonus = Math.min(CONFIG.hackerUnit.bonusMax, hackers * CONFIG.hackerUnit.bonusPer);
  const power = w.tierSpec(p).hackPower * (1 + hackerBonus);
  if (t.cls === 'golden' && t.role === 'neutral') return (h.goldenTimeSec * (w.overload ? CONFIG.match.overloadHackMult : 1)) / power;
  const owner = w.players[t.owner]!;
  let guards = 0;
  w.grid.query(t.x, t.y, CONFIG.guardian.auraRadius, (u) => {
    if (u !== t && u.owner === owner.id && u.cls === 'guardian' && u.active) guards++;
  });
  const resist = Math.min(CONFIG.guardian.hackResistMax, guards * CONFIG.guardian.hackResistPer);
  let near = 0;
  w.grid.query(t.x, t.y, h.networkRadius, (u) => {
    if (u !== t && u.owner === owner.id && u.active) near++;
  });
  const network = Math.min(h.networkStrengthMax, near * h.networkStrengthPer);
  const hpFactor = h.minHpFactor + (1 - h.minHpFactor) * Math.max(0, t.hp / t.maxHp);
  const stunned = w.isStunned(t) ? h.stunnedTargetMult : 1;
  const overload = (w.overload ? CONFIG.match.overloadHackMult : 1) * (buffActive(w, p, 'hackBoost') ? CONFIG.chaos.effects.hackTimeMult : 1);
  const soft = owner.humanSeat && !p.humanSeat ? DIFFICULTY_PROFILES[w.difficulty].vsHumanHackTimeMult : 1;
  return (h.baseTimeSec * CONFIG.classes[t.cls].hackMult * hpFactor * (1 + resist) * (1 + network) * stunned * overload * soft) / power;
}

export function cancelHack(w: World, p: Player, reason: 'range' | 'shield' | 'interrupted' | 'lost'): void {
  if (p.hackTarget < 0) return;
  w.events.push({ t: 'hackFail', player: p.id, target: p.hackTarget, reason });
  p.hackTarget = -1;
  p.hackProgress = 0;
  p.hackLostTicks = 0;
  p.hackReadyAt = w.tick + secToTicks(CONFIG.hack.cooldownSec);
}

/** Damage taken while channelling pushes progress back (enemy interference). */
export function interruptHack(w: World, p: Player, hpFraction: number): void {
  p.hackProgress -= hpFraction * CONFIG.hack.interruptPerHpFrac;
  if (p.hackProgress < 0) cancelHack(w, p, 'interrupted');
}

function progressHack(w: World, p: Player): void {
  const t = w.unit(p.hackTarget);
  if (!t || !isHackable(w, p, t)) {
    if (t && t.active && t.owner >= 0 && t.owner !== p.id && w.isShielded(w.players[t.owner]!)) {
      const d = w.players[t.owner]!;
      d.stats.defenses++;
      w.events.push({ t: 'defense', player: d.id });
      cancelHack(w, p, 'shield');
    } else cancelHack(w, p, 'lost');
    return;
  }
  const c = w.core(p);
  const range = hackRange(w, p) * 1.15;
  const ok = dist2(c.x, c.y, t.x, t.y) <= range * range && w.statics.lineOfSight(c.x, c.y, t.x, t.y);
  if (!ok) {
    if (++p.hackLostTicks > secToTicks(CONFIG.hack.loseTargetSec)) cancelHack(w, p, 'range');
    return;
  }
  p.hackLostTicks = 0;
  p.aimAngle = Math.atan2(t.y - c.y, t.x - c.x);
  if (p.hackProgress < 1) p.hackProgress = Math.min(1, p.hackProgress + DT / hackTimeSec(w, p, t));
  if (p.hackProgress < 1) return;
  const rest = CONFIG.hack.cost * (1 - CONFIG.hack.startCostFrac);
  if (!w.spend(p, rest)) {
    if (w.tick % CONFIG.tickRate === 0) w.events.push({ t: 'denied', player: p.id, what: 'hack', reason: 'energy' });
    return;
  }
  completeHack(w, p, t);
}

function completeHack(w: World, p: Player, t: Unit): void {
  const from = t.owner;
  let chain = 0;
  if (t.role === 'neutral') {
    w.addFollower(p, t);
    t.immuneUntil = w.tick + secToTicks(CONFIG.hack.immunitySec);
    p.stats.stolen++;
  } else chain = convert(w, t, p);
  w.events.push({ t: 'hackSuccess', player: p.id, target: t.id, from, chain, x: t.x, y: t.y });
  addMega(w, p, CONFIG.mega.perHack);
  p.hackTarget = -1;
  p.hackProgress = 0;
  p.hackReadyAt = w.tick + secToTicks(CONFIG.hack.cooldownSec);
}

/**
 * Transfer an enemy follower to the attacker, with a bounded chain reaction
 * along network links. Returns the number of additional robots affected.
 */
export function convert(w: World, t: Unit, a: Player): number {
  const d = w.players[t.owner]!;
  const ch = CONFIG.chain;
  const maxTotal = ch.maxTotal + w.tierSpec(a).chainBonus + (w.overload ? CONFIG.match.overloadChainBonus : 0);
  const chainIds: number[] = [];
  if (w.tick >= a.chainReadyAt) {
    // Children in the defender's network = followers relaying through the hacked robot.
    const children = (parent: Unit): Unit[] => {
      const out: Unit[] = [];
      for (let i = 0; i < d.followerCount; i++) {
        const u = w.unit(d.followers[i]!)!;
        if (u.link === parent.id && u !== t) out.push(u);
      }
      out.sort((x, y) => dist2(x.x, x.y, parent.x, parent.y) - dist2(y.x, y.y, parent.x, parent.y) || x.id - y.id);
      return out;
    };
    const queue: { u: Unit; depth: number }[] = [{ u: t, depth: 0 }];
    const range2 = ch.range * ch.range;
    while (queue.length && chainIds.length < maxTotal) {
      const node = queue.shift()!;
      let taken = 0;
      for (const cu of children(node.u)) {
        if (chainIds.length >= maxTotal || (node.depth === 0 && taken >= ch.maxDirect)) break;
        if (cu.cls === 'guardian' || cu.cls === 'golden' || w.tick < cu.immuneUntil) continue;
        if (dist2(cu.x, cu.y, node.u.x, node.u.y) > range2 || chainIds.includes(cu.id)) continue;
        chainIds.push(cu.id);
        taken++;
        queue.push({ u: cu, depth: node.depth + 1 });
      }
    }
  }
  const immune = w.tick + secToTicks(CONFIG.hack.immunitySec);
  w.removeFollower(d, t);
  w.addFollower(a, t);
  t.immuneUntil = immune;
  a.stats.stolen++;
  d.stats.lost++;
  let chained = 0;
  for (const id of chainIds) {
    const cu = w.unit(id)!;
    if (cu.owner !== d.id || cu.role !== 'follower') continue;
    w.removeFollower(d, cu);
    d.stats.lost++;
    chained++;
    if (w.spend(a, ch.energyPerRobot) && w.addFollower(a, cu)) {
      cu.immuneUntil = immune;
      a.stats.stolen++;
    } else {
      const ang = Math.atan2(cu.y - t.y, cu.x - t.x);
      w.makeNeutral(cu, secToTicks(CONFIG.neutrals.stunSec), Math.cos(ang) * 110, Math.sin(ang) * 110);
      w.events.push({ t: 'drop', unit: cu.id, from: d.id });
    }
  }
  if (chained > 0) {
    a.chainReadyAt = w.tick + secToTicks(ch.cooldownSec);
    a.stats.bestChain = Math.max(a.stats.bestChain, chained + 1);
  }
  return chained;
}
