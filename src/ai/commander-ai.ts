/**
 * Strategic AI commanders.
 *
 * Utility-based: a few times per second each AI scores candidate goals
 * (recruit, fight, hack, capture, defend, event, retreat, recharge, explore)
 * using army size and composition, health, energy, nearby threats, relative
 * combat power, line of sight, remaining time and available objectives,
 * weighted by personality. Movement uses A* on the nav grid; aiming leads
 * targets with a small error; firing waits for a reaction delay.
 *
 * AIs produce exactly the PlayerInput a human sends: no hidden resources,
 * no impossible actions. The same module substitutes for disconnected humans.
 */
import { CONFIG, secToTicks } from '../shared/config.ts';
import { clamp, dist2 } from '../shared/math.ts';
import { Rng } from '../shared/rng.ts';
import { NEUTRAL, type PersonalityKind, type Player, type PlayerInput, type Unit } from '../shared/types.ts';
import type { World } from '../sim/world.ts';
import type { AIProfile } from './difficulty.ts';
import { buffActive } from '../sim/chaos.ts';
import { megaFull } from '../sim/mega.ts';

/**
 * Early protection (easier levels): a human seat is not attacked during the
 * first seconds unless it attacked this AI first. Never applies to AI seats.
 */
function isProtected(w: World, p: Player, ownerId: number, _P: AIProfile): boolean {
  return w.graceProtects(p, ownerId);
}

type GoalKind = 'recruit' | 'fight' | 'hack' | 'capture' | 'defend' | 'event' | 'retreat' | 'recharge' | 'explore' | 'pickup' | 'portal';

interface Goal {
  kind: GoalKind;
  x: number;
  y: number;
  targetId: number;
  score: number;
}

export interface AIMemory {
  rng: Rng;
  nextThinkTick: number;
  goal: Goal;
  path: { x: number; y: number }[];
  pathIdx: number;
  pathFor: { x: number; y: number };
  nextRepathTick: number;
  lastX: number;
  lastY: number;
  stuckTicks: number;
  unstickUntil: number;
  shotTarget: number;
  seenSince: number;
  wantHack: boolean;
  wantShield: boolean;
  wantDash: boolean;
  strafe: number;
  hackAim: number | null;
  /** Custom agent configuration (AI Lab); undefined = personality defaults. */
  brain?: AgentBrain;
  /** Memory of a dangerous area (AI Lab "memory" concept). */
  recall: { x: number; y: number; until: number } | null;
}

export function createAIMemory(seed: number, brain?: AgentBrain): AIMemory {
  return {
    brain,
    recall: null,
    rng: new Rng(seed),
    nextThinkTick: 0,
    goal: { kind: 'explore', x: CONFIG.world.width / 2, y: CONFIG.world.height / 2, targetId: -1, score: 0 },
    path: [],
    pathIdx: 0,
    pathFor: { x: -1, y: -1 },
    nextRepathTick: 0,
    lastX: 0,
    lastY: 0,
    stuckTicks: 0,
    unstickUntil: 0,
    shotTarget: -1,
    seenSince: -1,
    wantHack: false,
    wantShield: false,
    wantDash: false,
    strafe: 1,
    hackAim: null,
  };
}

export interface Weights {
  recruit: number;
  fight: number;
  hack: number;
  capture: number;
  defend: number;
  event: number;
  caution: number;
}

export const PERSONALITY_WEIGHTS: Record<PersonalityKind, Weights> = {
  aggressive: { recruit: 1.0, fight: 1.5, hack: 0.8, capture: 0.6, defend: 0.5, event: 0.9, caution: 0.6 },
  opportunist: { recruit: 1.0, fight: 1.1, hack: 1.1, capture: 0.7, defend: 0.5, event: 1.2, caution: 1.0 },
  expansionist: { recruit: 1.3, fight: 0.7, hack: 0.8, capture: 1.1, defend: 0.6, event: 1.0, caution: 1.15 },
  defender: { recruit: 1.1, fight: 0.85, hack: 0.7, capture: 1.5, defend: 1.7, event: 0.8, caution: 1.2 },
  hacker: { recruit: 0.95, fight: 0.7, hack: 1.8, capture: 0.7, defend: 0.6, event: 1.0, caution: 1.0 },
};

/**
 * Every tunable of the decision-making, grouped by the agent-design concepts
 * taught in the AI Lab. The defaults reproduce the five built-in personalities.
 */
export interface AgentBrain {
  /** Objectives: utility weights. */
  weights: Weights;
  /** Constraint: only engage commanders when my power ≥ ratio × theirs. */
  fightRatioMin: number;
  /** Constraint: retreat when hit below this fraction of HP. */
  retreatHp: number;
  /** Constraint: energy kept in reserve before starting a hack. */
  energyReserve: number;
  /** Tools the agent may use. */
  tools: { hack: boolean; shield: boolean; dash: boolean; buildings: boolean };
  /** Context: perception radius multiplier (bigger = more to consider, slower decisions). */
  perception: number;
  /** Planning: distance horizon multiplier (far-sighted vs. greedy). */
  horizon: number;
  /** Planning: urgency multiplier during the final assault. */
  finalPush: number;
  /** Memory: bonus for keeping the current goal (hysteresis). */
  commitment: number;
  /** Memory: seconds a dangerous area is remembered and avoided (0 = no memory). */
  threatRecallSec: number;
  /** Decision cadence (s). */
  thinkSec: number;
}

const DEFAULT_BRAINS = new Map<PersonalityKind, AgentBrain>();
export function defaultBrain(k: PersonalityKind): AgentBrain {
  let b = DEFAULT_BRAINS.get(k);
  if (!b) {
    const weights = PERSONALITY_WEIGHTS[k];
    b = {
      weights,
      fightRatioMin: k === 'aggressive' ? 0.85 : 1.0,
      retreatHp: 0.3 * weights.caution,
      energyReserve: 4,
      tools: { hack: true, shield: true, dash: true, buildings: true },
      perception: 1,
      horizon: 1,
      finalPush: 1.3,
      commitment: 1.25,
      threatRecallSec: 0,
      thinkSec: CONFIG.ai.thinkIntervalSec,
    };
    DEFAULT_BRAINS.set(k, b);
  }
  return b;
}

const IDLE: PlayerInput = { mx: 0, my: 0, ax: 0, ay: 0, fire: false, hack: false, shield: false, dash: false };

/** Rough combat power used for threat assessment. */
export function combatPower(w: World, p: Player): number {
  if (!p.alive) return 0;
  const c = w.core(p);
  const k = p.classCounts;
  return 2 + (c.hp / 100) * 2 + p.tier * 1.2 + k.soldier * 0.9 + k.guardian * 0.7 + k.golden * 3 + k.worker * 0.25 + k.medic * 0.4 + k.hacker * 0.3;
}

export function computeAIInput(w: World, p: Player, m: AIMemory): PlayerInput {
  if (!p.alive) return IDLE;
  const c = w.core(p);
  const out: PlayerInput = { ...IDLE };

  // Stuck detection.
  if (dist2(c.x, c.y, m.lastX, m.lastY) < 1.5 && Math.hypot(p.input.mx, p.input.my) > 0.5) m.stuckTicks++;
  else m.stuckTicks = 0;
  m.lastX = c.x;
  m.lastY = c.y;
  if (m.stuckTicks > secToTicks(0.8)) {
    m.unstickUntil = w.tick + secToTicks(0.6);
    m.strafe = -m.strafe;
    m.stuckTicks = 0;
    m.nextRepathTick = w.tick;
  }

  // Just teleported: drop the old path at once.
  if (p.teleportTick === w.tick - 1) {
    m.nextRepathTick = w.tick;
    m.nextThinkTick = Math.min(m.nextThinkTick, w.tick);
  }
  if (w.tick >= m.nextThinkTick) {
    think(w, p, c, m);
    m.nextThinkTick = w.tick + secToTicks((m.brain ?? defaultBrain(p.personality)).thinkSec * w.aiProfile(p).thinkMult) + m.rng.int(0, 3);
  }

  // ---- movement along the path to the goal
  const g = m.goal;
  if (g.targetId >= 0) {
    const t = w.unit(g.targetId);
    if (t && t.active) {
      g.x = t.x;
      g.y = t.y;
    }
  }
  let mx = 0;
  let my = 0;
  const gd = Math.sqrt(dist2(c.x, c.y, g.x, g.y));
  const holdDist = g.kind === 'fight' ? 260 : g.kind === 'hack' ? 150 : g.kind === 'capture' || g.kind === 'defend' || g.kind === 'event' ? 30 : g.kind === 'pickup' || g.kind === 'portal' ? 6 : 12;
  if (gd > holdDist) {
    if (w.tick >= m.nextRepathTick || dist2(g.x, g.y, m.pathFor.x, m.pathFor.y) > 140 * 140) {
      m.path = w.nav.findPath(c.x, c.y, g.x, g.y, c.radius);
      m.pathIdx = 0;
      m.pathFor = { x: g.x, y: g.y };
      m.nextRepathTick = w.tick + secToTicks(CONFIG.ai.repathSec) + m.rng.int(0, 8);
    }
    while (m.pathIdx < m.path.length - 1) {
      const wp = m.path[m.pathIdx]!;
      if (dist2(c.x, c.y, wp.x, wp.y) < 28 * 28) m.pathIdx++;
      else break;
    }
    const wp = m.path[m.pathIdx] ?? { x: g.x, y: g.y };
    const dx = wp.x - c.x;
    const dy = wp.y - c.y;
    const d = Math.hypot(dx, dy) || 1;
    mx = dx / d;
    my = dy / d;
  } else if (g.kind === 'fight') {
    // Strafe around the opponent at fighting distance.
    const dx = g.x - c.x;
    const dy = g.y - c.y;
    const d = Math.hypot(dx, dy) || 1;
    mx = (-dy / d) * m.strafe;
    my = (dx / d) * m.strafe;
    if (gd < 170) {
      mx -= dx / d;
      my -= dy / d;
    }
    if (m.rng.chance(0.01)) m.strafe = -m.strafe;
  } else if (g.kind === 'capture' || g.kind === 'defend' || g.kind === 'event') {
    // Small patrol inside the zone so the AI isn't a sitting duck.
    const a = (w.tick / 40 + p.id) % (Math.PI * 2);
    mx = Math.cos(a) * 0.35;
    my = Math.sin(a) * 0.35;
  }
  if (w.tick < m.unstickUntil) {
    const a = Math.atan2(my, mx) + (Math.PI / 2) * m.strafe;
    mx = Math.cos(a);
    my = Math.sin(a);
  }
  const mm = Math.hypot(mx, my);
  if (mm > 1) {
    mx /= mm;
    my /= mm;
  }
  out.mx = mx;
  out.my = my;

  // ---- aim & fire (same rules as humans: needs line of sight, cooldowns in sim)
  const P = w.aiProfile(p);
  if ((w.tick + p.id) % 4 === 0) m.shotTarget = pickShotTarget(w, p, c, P);
  const st = m.shotTarget >= 0 ? w.unit(m.shotTarget) : undefined;
  if (st && st.active && st.owner !== p.id && st.owner !== NEUTRAL) {
    if (m.seenSince < 0) m.seenSince = w.tick;
    const spd = CONFIG.weapons[w.weaponsOf(p)[0] ?? 'pulse'].speed;
    const d = Math.sqrt(dist2(c.x, c.y, st.x, st.y));
    // Difficulty: how well the AI leads moving targets, and how precise it is.
    const lead = (d / spd) * P.leadFactor;
    const err = m.rng.range(-P.aimErrorRad, P.aimErrorRad);
    const a = Math.atan2(st.y + st.vy * lead - c.y, st.x + st.vx * lead - c.x) + err;
    out.ax = Math.cos(a);
    out.ay = Math.sin(a);
    out.fire = w.tick - m.seenSince >= secToTicks(P.reactionSec) && p.hackTarget < 0;
  } else {
    m.seenSince = -1;
    if (g.kind === 'hack' || g.kind === 'event') {
      const a = Math.atan2(g.y - c.y, g.x - c.x);
      out.ax = Math.cos(a) * 0.5;
      out.ay = Math.sin(a) * 0.5;
    }
  }

  // ---- abilities (hack aims at its intended target on the press tick)
  if (m.wantHack && m.hackAim !== null) {
    out.ax = Math.cos(m.hackAim);
    out.ay = Math.sin(m.hackAim);
    out.fire = false;
  }
  out.hack = m.wantHack || p.hackTarget >= 0;
  out.shield = m.wantShield;
  out.dash = m.wantDash;
  // MEGA PULSE: released when enough enemies are packed around (easier levels wait for bigger crowds).
  if (megaFull(p) && w.tick % 6 === p.id % 6 && !w.isStunned(c)) {
    let n = 0;
    let cmd = false;
    w.grid.query(c.x, c.y, CONFIG.mega.radius * 0.8, (u) => {
      if (!u.active || u.role === 'dead' || u.owner === NEUTRAL || u.owner === p.id || !w.players[u.owner] || isProtected(w, p, u.owner, P)) return;
      n++;
      if (u.role === 'commander') cmd = true;
    });
    const need = P.fightMult < 0.5 ? 6 : 3;
    if ((n >= need || (cmd && n >= 2 && P.fightMult >= 0.5)) && m.rng.chance(Math.min(1, 0.3 + P.fightMult * 0.5))) out.mega = true;
  }
  m.wantShield = false;
  m.wantDash = false;
  m.wantHack = false;
  m.hackAim = null;
  return out;
}

function pickShotTarget(w: World, p: Player, c: Unit, P: AIProfile): number {
  const range = CONFIG.weapons[w.weaponsOf(p)[0] ?? 'pulse'].range * 0.9;
  let best = -1;
  let bs = Infinity;
  w.grid.query(c.x, c.y, range, (u, d2) => {
    if (!u.active || u.owner === NEUTRAL || u.owner === p.id || u.role === 'dead') return;
    const op = w.players[u.owner]!;
    if (w.isShielded(op) || isProtected(w, p, u.owner, P)) return;
    let s = Math.sqrt(d2);
    if (u.role === 'commander') s -= 120;
    s -= (1 - u.hp / u.maxHp) * 60;
    if (s < bs && w.statics.lineOfSight(c.x, c.y, u.x, u.y)) {
      bs = s;
      best = u.id;
    }
  });
  return best;
}

function think(w: World, p: Player, c: Unit, m: AIMemory): void {
  const B = m.brain ?? defaultBrain(p.personality);
  const P = w.aiProfile(p);
  const W = B.weights;
  const R = B.perception * P.perceptionMult;
  const focus = (q: Player): number => (q.humanSeat ? P.humanFocus : 1);
  const leader = w.leader();
  const H = B.horizon;
  const hpFrac = c.hp / c.maxHp;
  const myPower = combatPower(w, p);
  const timeLeft = w.timeLeftSec;
  const urgency = timeLeft < CONFIG.match.finalAssaultSec ? B.finalPush : 1;
  const hackCost = CONFIG.hack.cost;
  const goals: Goal[] = [];
  const dist = (x: number, y: number): number => Math.sqrt(dist2(c.x, c.y, x, y));

  // ---- threat assessment
  let threat: Player | null = null;
  let threatScore = 0;
  for (const q of w.players) {
    if (q.id === p.id || !q.alive) continue;
    const qc = w.core(q);
    const d = dist(qc.x, qc.y);
    if (d > 650 * R) continue;
    const ratio = combatPower(w, q) / Math.max(1, myPower);
    const s = (ratio * 400) / (d + 100);
    if (s > threatScore) {
      threatScore = s;
      threat = q;
    }
  }
  const recentlyHit = w.tick - p.lastDamageTick < secToTicks(1.5);
  if (B.threatRecallSec > 0 && threat && threatScore > 1.6) {
    const tc = w.core(threat);
    m.recall = { x: tc.x, y: tc.y, until: w.tick + secToTicks(B.threatRecallSec) };
  }

  // ---- defensive reflexes
  const beingHacked = w.players.some((q) => {
    if (q.id === p.id || q.hackTarget < 0) return false;
    const t = w.unit(q.hackTarget);
    return !!t && t.owner === p.id && q.hackProgress > 0.3;
  });
  const shieldReady = w.tick >= p.shieldReadyAt && p.energy >= CONFIG.shield.cost;
  if (B.tools.shield && shieldReady && ((beingHacked && m.rng.chance((0.35 * W.caution + 0.2) * P.shieldReaction)) || (recentlyHit && hpFrac < 0.4 && m.rng.chance(P.shieldReaction)))) m.wantShield = true;

  // ---- retreat
  if ((hpFrac < B.retreatHp && recentlyHit) || (threat && threatScore > 2.4 * W.caution && hpFrac < 0.7)) {
    const repair = w.buildings.find((b) => b.type === 'repair' && b.owner === p.id);
    let tx: number;
    let ty: number;
    if (repair) {
      tx = repair.zx;
      ty = repair.zy;
    } else if (threat) {
      const tc = w.core(threat);
      const a = Math.atan2(c.y - tc.y, c.x - tc.x);
      tx = clamp(c.x + Math.cos(a) * 500, 100, w.map.width - 100);
      ty = clamp(c.y + Math.sin(a) * 500, 100, w.map.height - 100);
    } else {
      const s = w.safestSpawn(p);
      tx = s.x;
      ty = s.y;
    }
    goals.push({ kind: 'retreat', x: tx, y: ty, targetId: -1, score: 3 * W.caution });
    if (B.tools.dash && recentlyHit && w.tick >= p.dashReadyAt && p.energy >= CONFIG.dash.cost + 10) m.wantDash = true;
  }

  // ---- recruit: neutrals, valued by local cluster density
  const neutrals: Unit[] = [];
  w.grid.query(c.x, c.y, 900 * R, (u) => {
    if (u.role === 'neutral' && u.cls !== 'golden' && u.active) neutrals.push(u);
  });
  neutrals.sort((a, b) => dist2(a.x, a.y, c.x, c.y) - dist2(b.x, b.y, c.x, c.y) || a.id - b.id);
  for (const u of neutrals.slice(0, 6)) {
    let cluster = 0;
    for (const v of neutrals) if (dist2(u.x, u.y, v.x, v.y) < 130 * 130) cluster++;
    const s = (W.recruit * urgency * (0.6 + cluster * 0.5)) / (1 + dist(u.x, u.y) / (350 * H));
    goals.push({ kind: 'recruit', x: u.x, y: u.y, targetId: u.id, score: s });
  }

  // ---- fight: commanders we can beat (opportunists love weakened ones)
  for (const q of w.players) {
    if (q.id === p.id || !q.alive || w.isShielded(q) || isProtected(w, p, q.id, P)) continue;
    const qc = w.core(q);
    const d = dist(qc.x, qc.y);
    if (d > 750 * R) continue;
    const ratio = myPower / Math.max(1, combatPower(w, q));
    if (ratio < B.fightRatioMin + P.fightRatioAdd) continue;
    const weak = p.personality === 'opportunist' ? 1 + (1 - qc.hp / qc.maxHp) * 1.5 : 1;
    const bounty = q.bounty ? 1.6 : 1;
    // Harder levels gang up on a runaway leader (coordinated pressure), human or AI alike.
    const pressure = leader && leader.id === q.id ? 1 + P.leaderPressure : 1;
    goals.push({ kind: 'fight', x: qc.x, y: qc.y, targetId: qc.id, score: (W.fight * P.fightMult * focus(q) * pressure * Math.min(2, ratio) * weak * bounty * hpFrac * 1.4) / (1 + d / (450 * H)) });
  }

  // ---- hack: steal edge robots of other armies
  if (B.tools.hack && p.energy >= hackCost + B.energyReserve) {
    let bestU: Unit | null = null;
    let bs = 0;
    w.grid.query(c.x, c.y, 560 * R, (u) => {
      if (u.role !== 'follower' || u.owner === p.id || w.tick < u.immuneUntil) return;
      const owner = w.players[u.owner]!;
      if (w.isShielded(owner) || isProtected(w, p, owner.id, P)) return;
      let s = focus(owner) / (1 + dist(u.x, u.y) / 260);
      if (u.cls === 'soldier' || u.cls === 'medic') s *= 1.25;
      if (u.cls === 'guardian') s *= 0.5;
      s *= 1 + (1 - u.hp / u.maxHp);
      if (owner.alive) {
        const oc = w.core(owner);
        if (dist2(oc.x, oc.y, u.x, u.y) < 200 * 200 && combatPower(w, owner) > myPower * 1.2) s *= 0.35;
      }
      if (s > bs) {
        bs = s;
        bestU = u;
      }
    });
    const bu = bestU as Unit | null;
    if (bu) goals.push({ kind: 'hack', x: bu.x, y: bu.y, targetId: bu.id, score: W.hack * P.hackMult * urgency * 1.5 * bs });
  }

  // ---- capture & defend buildings
  for (const b of B.tools.buildings ? w.buildings : []) {
    const d = dist(b.zx, b.zy);
    const value = b.type === 'factory' ? 1.35 : b.type === 'power' ? 1.0 : 0.8 + (hpFrac < 0.6 ? 0.8 : 0);
    if (b.owner !== p.id) {
      const enemyThere = w.players.some((q) => q.id !== p.id && q.alive && dist2(w.core(q).x, w.core(q).y, b.zx, b.zy) < 220 * 220 && combatPower(w, q) > myPower);
      goals.push({ kind: 'capture', x: b.zx, y: b.zy, targetId: -1, score: (W.capture * value * (enemyThere ? 0.4 : 1) * 1.3) / (1 + d / 650) });
    } else {
      const raider = w.players.some((q) => q.id !== p.id && q.alive && dist2(w.core(q).x, w.core(q).y, b.zx, b.zy) < 320 * 320);
      if (raider || b.level < 1) goals.push({ kind: 'defend', x: b.zx, y: b.zy, targetId: -1, score: (W.defend * value * 1.6) / (1 + d / 700) });
    }
  }

  // ---- timed events
  const ev = w.arenaEvent;
  if (ev) {
    const d = dist(ev.x, ev.y);
    if (ev.type === 'bountyHunt') {
      if (ev.targetId !== p.id) {
        const q = w.players[ev.targetId];
        if (q && q.alive && !isProtected(w, p, q.id, P) && myPower >= combatPower(w, q) * 0.8) goals.push({ kind: 'fight', x: ev.x, y: ev.y, targetId: q.coreId, score: (W.fight * P.fightMult * W.event * 2) / (1 + d / 800) });
      }
    } else if (ev.type === 'goldenRobot' && ev.phase === 'active' && B.tools.hack) {
      goals.push({ kind: 'hack', x: ev.x, y: ev.y, targetId: ev.targetId, score: (W.event * urgency * 2.4) / (1 + d / 900) });
    } else {
      goals.push({ kind: 'event', x: ev.x, y: ev.y, targetId: -1, score: (W.event * urgency * 2.0) / (1 + d / 900) });
    }
    if (d < 280 && ev.phase === 'active' && w.tick >= p.dashReadyAt && p.energy > 45 && ev.type === 'supplyDrop' && B.tools.dash) m.wantDash = true;
  }

  // ---- v0.4.3: pickups (crates, capsules, EMP) — same rules as humans: walk onto them.
  const PV = [1.0, 1.4, 1.9, 2.6];
  for (const pk of w.pickups) {
    const d = dist(pk.x, pk.y);
    if (d > 900 * R) continue;
    const value = pk.kind === 'crate' ? PV[pk.rarity]! : pk.kind === 'capsule' ? 1.3 : 1.2;
    goals.push({ kind: 'pickup', x: pk.x, y: pk.y, targetId: -1, score: (P.pickupMult * value * (0.6 + W.event * 0.4) * urgency) / (1 + d / 420) });
  }

  // Temporary boosts are used while they last.
  if (buffActive(w, p, 'rapid') || buffActive(w, p, 'overdrive')) for (const gl of goals) if (gl.kind === 'fight') gl.score *= 1.3;
  if (buffActive(w, p, 'hackBoost')) for (const gl of goals) if (gl.kind === 'hack') gl.score *= 1.3;

  // ---- recharge
  if (p.energy < 20) {
    let best = w.map.pads[0]!;
    let bd = Infinity;
    for (const pad of w.map.pads) {
      const d = dist2(pad.x, pad.y, c.x, c.y);
      if (d < bd) {
        bd = d;
        best = pad;
      }
    }
    goals.push({ kind: 'recharge', x: best.x, y: best.y, targetId: -1, score: 0.9 / (1 + Math.sqrt(bd) / 800) });
  }

  // ---- explore fallback
  if (goals.length === 0 || m.rng.chance(0.02)) {
    const s = m.rng.pick(w.map.spawners);
    goals.push({ kind: 'explore', x: s.x, y: s.y, targetId: -1, score: 0.15 });
  }

  // Hysteresis: keep the current goal unless something is clearly better.
  for (const gl of goals) if (gl.kind === m.goal.kind && gl.targetId === m.goal.targetId) gl.score *= B.commitment;
  if (m.recall && w.tick < m.recall.until) {
    const rc = m.recall;
    for (const gl of goals) if (gl.kind !== 'retreat' && dist2(gl.x, gl.y, rc.x, rc.y) < 260 * 260) gl.score *= 0.45;
  }
  // Early protection: keep a respectful distance from a protected human's army (no accidental clashes).
  const guarded = w.players.filter((q) => q.id !== p.id && q.alive && isProtected(w, p, q.id, P)).map((q) => w.core(q));
  if (guarded.length) {
    for (let i = goals.length - 1; i >= 0; i--) {
      const g = goals[i]!;
      if (g.kind !== 'retreat' && guarded.some((h) => dist2(h.x, h.y, g.x, g.y) < 520 * 520)) goals.splice(i, 1);
    }
    if (goals.length === 0) goals.push({ kind: 'explore', x: w.map.width / 2, y: w.map.height / 2, targetId: -1, score: 0.15 });
  }
  goals.sort((a, b) => b.score - a.score);
  let best = goals[0]!;
  // ---- v0.4.3: portals for escapes and long shortcuts (only when one is close and ready).
  if (w.portals.length && w.tick >= p.portalReadyAt) {
    let near: (typeof w.portals)[number] | null = null;
    let nd = Infinity;
    for (const q of w.portals) {
      const d = dist(q.x, q.y);
      if (d < nd) {
        nd = d;
        near = q;
      }
    }
    if (near) {
      const exit = w.portals[near.exit]!;
      const viaPortal = nd + Math.sqrt(dist2(exit.x, exit.y, best.x, best.y)) + 250;
      const direct = dist(best.x, best.y);
      const escape = best.kind === 'retreat' && threat && nd < 320 && dist2(exit.x, exit.y, w.core(threat).x, w.core(threat).y) > 900 * 900;
      const shortcut = best.kind !== 'retreat' && nd < 450 * P.pickupMult && direct > 1300 && viaPortal < direct * 0.6;
      if (escape || shortcut) best = { kind: 'portal', x: near.x, y: near.y, targetId: -1, score: best.score };
    }
  }
  // Natural mistakes on easier levels: sometimes settle for the second-best plan (never when fleeing).
  if (goals.length > 1 && best.kind !== 'retreat' && P.mistakeChance > 0 && m.rng.chance(P.mistakeChance)) best = goals[1]!;
  m.goal = best;

  // Start a hack when the chosen target is reachable now.
  if (best.kind === 'hack' && p.hackTarget < 0 && w.tick >= p.hackReadyAt && p.energy >= hackCost) {
    const t = w.unit(best.targetId);
    const range = CONFIG.hack.range + w.tierSpec(p).hackRangeBonus;
    if (t && dist2(t.x, t.y, c.x, c.y) < (range * 0.9) ** 2 && w.statics.lineOfSight(c.x, c.y, t.x, t.y)) {
      m.hackAim = Math.atan2(t.y - c.y, t.x - c.x);
      m.wantHack = true;
    }
  } else if (B.tools.hack && p.hackTarget < 0 && p.energy >= hackCost + Math.max(20, B.energyReserve) && m.rng.chance(W.hack * 0.25 * P.hackMult)) {
    // Opportunistic hack of anything in reach.
    const t = hackableNearby(w, p, c, P);
    if (t) {
      m.hackAim = Math.atan2(t.y - c.y, t.x - c.x);
      m.wantHack = true;
    }
  }
}

function hackableNearby(w: World, p: Player, c: Unit, P: AIProfile): Unit | null {
  const range = (CONFIG.hack.range + w.tierSpec(p).hackRangeBonus) * 0.9;
  let found: Unit | null = null;
  w.grid.query(c.x, c.y, range, (u) => {
    if (found || u.role !== 'follower' || u.owner === p.id || w.tick < u.immuneUntil) return;
    if (w.isShielded(w.players[u.owner]!) || isProtected(w, p, u.owner, P)) return;
    if (w.statics.lineOfSight(c.x, c.y, u.x, u.y)) found = u;
  });
  return found;
}
