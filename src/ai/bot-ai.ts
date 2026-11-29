/**
 * AI opponents. They produce exactly the same PlayerInput a human sends, so
 * an AI can substitute for a disconnected player on the server without any
 * special casing in the rules. Decisions are re-evaluated a few times per
 * second; steering runs every tick.
 */
import { CONFIG, secToTicks } from '../shared/config.ts';
import { clamp, dist2, pointInInflatedRect } from '../shared/math.ts';
import { Rng } from '../shared/rng.ts';
import type { Player, PlayerInput, Robot } from '../shared/types.ts';
import type { World } from '../sim/world.ts';

type Mode = 'collect' | 'hunt' | 'raid' | 'flee' | 'recharge' | 'event' | 'roam';

export interface AIMemory {
  rng: Rng;
  nextThinkTick: number;
  mode: Mode;
  tx: number;
  ty: number;
  targetId: number;
  wantShield: boolean;
  wantBoost: boolean;
  lastX: number;
  lastY: number;
  stuckTicks: number;
}

export function createAIMemory(seed: number): AIMemory {
  return {
    rng: new Rng(seed),
    nextThinkTick: 0,
    mode: 'roam',
    tx: CONFIG.arena.width / 2,
    ty: CONFIG.arena.height / 2,
    targetId: -1,
    wantShield: false,
    wantBoost: false,
    lastX: 0,
    lastY: 0,
    stuckTicks: 0,
  };
}

export const AI_PERSONALITIES = [
  { aggression: 0.8, caution: 0.35, greed: 0.5 },
  { aggression: 0.5, caution: 0.55, greed: 0.7 },
  { aggression: 0.3, caution: 0.8, greed: 0.9 },
  { aggression: 0.65, caution: 0.5, greed: 0.6 },
] as const;

const IDLE: PlayerInput = { mx: 0, my: 0, shield: false, overclock: false };

export function computeAIInput(w: World, p: Player, m: AIMemory): PlayerInput {
  if (!p.alive) return IDLE;
  const c = w.core(p);

  // Stuck detection (e.g. pinned against a chip).
  if (dist2(c.x, c.y, m.lastX, m.lastY) < 4) m.stuckTicks++;
  else m.stuckTicks = 0;
  m.lastX = c.x;
  m.lastY = c.y;
  if (m.stuckTicks > secToTicks(0.8)) {
    m.mode = 'roam';
    m.targetId = -1;
    m.tx = clamp(c.x + m.rng.range(-400, 400), 80, w.arena.width - 80);
    m.ty = clamp(c.y + m.rng.range(-400, 400), 80, w.arena.height - 80);
    m.stuckTicks = 0;
    m.nextThinkTick = w.tick + secToTicks(1);
  }

  if (w.tick >= m.nextThinkTick) {
    think(w, p, c, m);
    m.nextThinkTick = w.tick + secToTicks(CONFIG.ai.thinkIntervalSec) + m.rng.int(0, 3);
  }

  if (m.targetId >= 0) {
    const t = w.robot(m.targetId);
    const valid =
      !!t &&
      t.active &&
      (m.mode === 'collect'
        ? t.role === 'neutral'
        : m.mode === 'raid'
          ? t.role === 'follower' && t.owner !== p.id
          : true);
    if (t && valid) {
      m.tx = t.x;
      m.ty = t.y;
    } else {
      m.targetId = -1;
      m.nextThinkTick = w.tick;
    }
  }

  let dx = m.tx - c.x;
  let dy = m.ty - c.y;
  const d = Math.hypot(dx, dy);
  if (d < 6) {
    dx = 0;
    dy = 0;
  } else {
    dx /= d;
    dy /= d;
    [dx, dy] = steer(w, c.x, c.y, dx, dy);
  }

  const input: PlayerInput = { mx: dx, my: dy, shield: m.wantShield, overclock: m.wantBoost };
  m.wantShield = false;
  m.wantBoost = false;
  return input;
}

function think(w: World, p: Player, c: Robot, m: AIMemory): void {
  const pers = p.personality;
  const adv = CONFIG.crash.sizeAdvantage;
  const shieldReady = w.tick >= p.shieldReadyAt && p.energy >= CONFIG.abilities.shield.cost;
  const boostReady = w.tick >= p.boostReadyAt && p.energy >= CONFIG.abilities.overclock.cost + 15;

  // 1. Threat: a bigger core that could crash us.
  let threat: Player | null = null;
  let threatD2 = Infinity;
  const dangerR = CONFIG.ai.dangerRadius * (0.6 + pers.caution * 0.8);
  for (const q of w.players) {
    if (q.id === p.id || !q.alive || w.isShielded(q)) continue;
    if (q.followerCount < p.followerCount + adv) continue;
    const qc = w.core(q);
    const d2 = dist2(qc.x, qc.y, c.x, c.y);
    if (d2 < dangerR * dangerR && d2 < threatD2) {
      threat = q;
      threatD2 = d2;
    }
  }
  if (threat && !w.isShielded(p)) {
    const tc = w.core(threat);
    const d = Math.sqrt(threatD2);
    if (d < 75 && shieldReady && p.followerCount > 2) m.wantShield = true;
    if (d < 160 && boostReady) m.wantBoost = true;
    let ax = (c.x - tc.x) / (d || 1);
    let ay = (c.y - tc.y) / (d || 1);
    // Slide along walls instead of running into corners.
    const nx = c.x + ax * 300;
    const ny = c.y + ay * 300;
    if (nx < 100 || nx > w.arena.width - 100) ax *= -0.3;
    if (ny < 100 || ny > w.arena.height - 100) ay *= -0.3;
    m.mode = 'flee';
    m.targetId = -1;
    m.tx = clamp(c.x + ax * 300 + -ay * 120, 60, w.arena.width - 60);
    m.ty = clamp(c.y + ay * 300 + ax * 120, 60, w.arena.height - 60);
    return;
  }

  // 2. Defend: an enemy core is eating our network.
  for (const q of w.players) {
    if (q.id === p.id || !q.alive) continue;
    if (q.infectTarget >= 0) {
      const t = w.robot(q.infectTarget);
      if (t && t.owner === p.id && q.infectProgress > 0.3 && shieldReady && m.rng.chance(pers.caution)) {
        m.wantShield = true;
      }
    }
  }

  // 3. Hunt: a smaller core we can crash.
  const huntR = CONFIG.ai.huntRadius * (0.5 + pers.aggression);
  let prey: Player | null = null;
  let preyD2 = huntR * huntR;
  for (const q of w.players) {
    if (q.id === p.id || !q.alive || w.isShielded(q)) continue;
    if (p.followerCount < q.followerCount + adv) continue;
    const qc = w.core(q);
    const d2 = dist2(qc.x, qc.y, c.x, c.y);
    if (d2 < preyD2) {
      prey = q;
      preyD2 = d2;
    }
  }
  if (prey && m.rng.chance(0.4 + pers.aggression * 0.6)) {
    m.mode = 'hunt';
    m.targetId = prey.coreId;
    if (preyD2 < 260 * 260 && boostReady && m.rng.chance(pers.aggression)) m.wantBoost = true;
    return;
  }

  // 4. Raid: steal an enemy follower on the edge of a network.
  if (p.energy >= CONFIG.infect.cost + 8 && !w.isShielded(p)) {
    let best: Robot | null = null;
    let bestD2 = Math.pow(CONFIG.ai.preyRadius * (0.5 + pers.aggression), 2);
    w.grid.query(c.x, c.y, Math.sqrt(bestD2), (r, d2) => {
      if (r.role !== 'follower' || r.owner === p.id || w.tick < r.immuneUntil) return;
      const owner = w.players[r.owner]!;
      // Don't dive next to a core that can crash us.
      if (owner.followerCount >= p.followerCount + adv) {
        const oc = w.core(owner);
        if (dist2(oc.x, oc.y, r.x, r.y) < 110 * 110) return;
      }
      if (d2 < bestD2) {
        bestD2 = d2;
        best = r;
      }
    });
    const b = best as Robot | null;
    if (b && m.rng.chance(0.3 + pers.aggression * 0.7)) {
      m.mode = 'raid';
      m.targetId = b.id;
      return;
    }
  }

  // 5. Recharge when low on energy.
  if (p.energy < 22) {
    let pad = w.arena.pads[0]!;
    let pd = Infinity;
    for (const q of w.arena.pads) {
      const d2 = dist2(q.x, q.y, c.x, c.y);
      if (d2 < pd) {
        pd = d2;
        pad = q;
      }
    }
    if (pd < 650 * 650) {
      m.mode = 'recharge';
      m.targetId = -1;
      m.tx = pad.x;
      m.ty = pad.y;
      return;
    }
  }

  // 6. Arena events attract greedy bots.
  const ev = w.arenaEvent;
  if (ev && ev.type !== 'surge' && dist2(ev.x, ev.y, c.x, c.y) < 900 * 900 && m.rng.chance(pers.greed)) {
    if (m.mode !== 'event' || m.rng.chance(0.5)) {
      m.mode = 'event';
      m.targetId = -1;
      m.tx = ev.x + m.rng.range(-40, 40);
      m.ty = ev.y + m.rng.range(-40, 40);
      if (dist2(ev.x, ev.y, c.x, c.y) > 60 * 60) return;
    }
  }

  // 7. Collect neutrals: best value nearby.
  const candidates: { r: Robot; s: number }[] = [];
  w.grid.query(c.x, c.y, 650, (r, d2) => {
    if (r.role !== 'neutral') return;
    const rare = r.kind !== 'bot01' ? 1.8 : 1;
    candidates.push({ r, s: (rare * 1000) / (Math.sqrt(d2) + 60) });
  });
  if (candidates.length > 0) {
    candidates.sort((a, b) => b.s - a.s || a.r.id - b.r.id);
    const pick = candidates[Math.min(candidates.length - 1, m.rng.int(0, 2))]!;
    m.mode = 'collect';
    m.targetId = pick.r.id;
    return;
  }

  // 8. Nothing around: roam toward a spawner.
  if (m.mode !== 'roam' || dist2(m.tx, m.ty, c.x, c.y) < 80 * 80) {
    const s = m.rng.pick(w.arena.spawners);
    m.mode = 'roam';
    m.targetId = -1;
    m.tx = s.x;
    m.ty = s.y;
  }
}

const STEER_ANGLES = [0, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4, 2.0, -2.0];

function steer(w: World, x: number, y: number, dx: number, dy: number): [number, number] {
  const probe = 48;
  const pad = CONFIG.robot.coreRadius + 4;
  for (const a of STEER_ANGLES) {
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const rx = dx * cos - dy * sin;
    const ry = dx * sin + dy * cos;
    const px = x + rx * probe;
    const py = y + ry * probe;
    if (px < pad || py < pad || px > w.arena.width - pad || py > w.arena.height - pad) continue;
    let blocked = false;
    for (const o of w.arena.obstacles) {
      if (pointInInflatedRect(px, py, o, pad)) {
        blocked = true;
        break;
      }
    }
    if (!blocked) return [rx, ry];
  }
  return [dx, dy];
}
