/**
 * Authoritative game simulation.
 *
 * Pure TypeScript, no DOM, no timers, no Math.random(): the same code runs in
 * the browser (local mode) and will run inside the multiplayer server room.
 * Clients only send PlayerInput; everything else is decided here.
 */
import { CONFIG, DT, secToTicks } from '../shared/config.ts';
import { clamp, dist2, isFiniteNumber, resolveCircleRect } from '../shared/math.ts';
import { deriveSeed, Rng } from '../shared/rng.ts';
import {
  NEUTRAL,
  ROBOT_KINDS,
  type ArenaEvent,
  type ArenaEventType,
  type GameEvent,
  type MatchPhase,
  type Personality,
  type Player,
  type PlayerInput,
  type RankEntry,
  type Robot,
  type RobotKind,
} from '../shared/types.ts';
import { createArena, type ArenaLayout } from './arena.ts';
import { childrenOfSlot, MAX_SLOTS, SLOT_X, SLOT_Y } from './formation.ts';
import { SpatialGrid } from './spatial.ts';
import { computeAIInput, createAIMemory, type AIMemory } from '../ai/bot-ai.ts';

export interface PlayerSetup {
  name: string;
  isAI: boolean;
  personality?: Personality;
}

export interface WorldOptions {
  seed: number;
  players: PlayerSetup[];
  durationSec?: number;
  countdownSec?: number;
  /** Test/scenario hooks. Defaults reproduce the real match. */
  initialNeutrals?: number;
  disableSpawning?: boolean;
  disableEvents?: boolean;
}

const EMPTY_INPUT: PlayerInput = { mx: 0, my: 0, shield: false, overclock: false };

function emptyKindCounts(): Record<RobotKind, number> {
  return { bot01: 0, speed: 0, shield: 0, magnet: 0 };
}

export class World {
  readonly seed: number;
  readonly rng: Rng;
  readonly arena: ArenaLayout;
  readonly grid: SpatialGrid;

  tick = 0;
  phase: MatchPhase = 'countdown';
  readonly countdownTicks: number;
  readonly matchTicks: number;
  readonly endTick: number;

  readonly robots: Robot[] = [];
  private readonly byId = new Map<number, Robot>();
  private nextId = 1;
  readonly players: Player[] = [];
  private readonly aiMemory: AIMemory[] = [];

  arenaEvent: ArenaEvent | null = null;
  private nextEventTick: number;
  private lastEventType: ArenaEventType | null = null;
  surgeUntil = 0;
  frenzy = false;
  private spawnAcc = 0;
  private readonly spawningEnabled: boolean;
  private readonly eventsEnabled: boolean;

  /** Presentation events produced during the last step() call. */
  readonly events: GameEvent[] = [];

  constructor(opts: WorldOptions) {
    if (opts.players.length < 1 || opts.players.length > CONFIG.match.maxPlayers) {
      throw new Error(`World: player count must be 1..${CONFIG.match.maxPlayers}`);
    }
    this.seed = opts.seed >>> 0;
    this.rng = new Rng(this.seed);
    this.arena = createArena();
    this.grid = new SpatialGrid(this.arena.width, this.arena.height, 64);
    this.countdownTicks = secToTicks(opts.countdownSec ?? CONFIG.match.countdownSec);
    this.matchTicks = secToTicks(opts.durationSec ?? CONFIG.match.durationSec);
    this.endTick = this.countdownTicks + this.matchTicks;
    this.nextEventTick = this.countdownTicks + secToTicks(CONFIG.events.firstAtSec);

    this.spawningEnabled = !opts.disableSpawning;
    this.eventsEnabled = !opts.disableEvents;
    if (this.countdownTicks === 0) this.phase = 'playing';

    opts.players.forEach((setup, i) => this.addPlayer(setup, i));
    const initial = opts.initialNeutrals ?? CONFIG.neutrals.initial;
    for (let i = 0; i < initial; i++) this.spawnNeutralRandom();
  }

  // ---------------------------------------------------------------- setup

  private addPlayer(setup: PlayerSetup, id: number): void {
    const spawn = this.arena.playerSpawns[id % this.arena.playerSpawns.length]!;
    const core = this.createRobot('bot01', spawn.x, spawn.y);
    core.role = 'core';
    core.owner = id;
    const p: Player = {
      id,
      name: setup.name,
      isAI: setup.isAI,
      connected: !setup.isAI,
      personality: setup.personality ?? { aggression: 0.5, caution: 0.5, greed: 0.5 },
      coreId: core.id,
      alive: true,
      respawnAtTick: 0,
      energy: CONFIG.energy.start,
      shieldUntil: 0,
      shieldReadyAt: 0,
      boostUntil: 0,
      boostReadyAt: 0,
      chainReadyAt: 0,
      slots: new Array<number>(MAX_SLOTS).fill(-1),
      followerCount: 0,
      kindCounts: emptyKindCounts(),
      input: { ...EMPTY_INPUT },
      prevShield: false,
      prevOverclock: false,
      infectTarget: -1,
      infectProgress: 0,
      crashBy: -1,
      crashProgress: 0,
      stats: { captured: 0, converted: 0, lost: 0, defenses: 0, crashesDealt: 0, crashesTaken: 0, peak: 1, bestChain: 0 },
    };
    this.players.push(p);
    this.aiMemory.push(createAIMemory(deriveSeed(this.seed, 1000 + id)));
  }

  private createRobot(kind: RobotKind, x: number, y: number): Robot {
    const r: Robot = {
      id: this.nextId++,
      kind,
      role: 'neutral',
      owner: NEUTRAL,
      active: true,
      x,
      y,
      px: x,
      py: y,
      vx: 0,
      vy: 0,
      slot: -1,
      connectBy: -1,
      connectProgress: 0,
      immuneUntil: 0,
      stunUntil: 0,
      wanderAngle: this.rng.range(0, Math.PI * 2),
      bornTick: this.tick,
      changedTick: this.tick,
    };
    this.robots.push(r);
    this.byId.set(r.id, r);
    return r;
  }

  // ---------------------------------------------------------------- queries

  robot(id: number): Robot | undefined {
    return this.byId.get(id);
  }

  core(p: Player): Robot {
    return this.byId.get(p.coreId)!;
  }

  isShielded(p: Player): boolean {
    return this.tick < p.shieldUntil;
  }

  isBoosted(p: Player): boolean {
    return this.tick < p.boostUntil;
  }

  get playTick(): number {
    return Math.max(0, this.tick - this.countdownTicks);
  }

  get timeLeftSec(): number {
    return Math.max(0, (this.endTick - Math.max(this.tick, this.countdownTicks)) * DT);
  }

  get countdownLeftSec(): number {
    return Math.max(0, (this.countdownTicks - this.tick) * DT);
  }

  score(p: Player): number {
    return p.followerCount + (p.alive ? 1 : 0);
  }

  connectRadius(p: Player): number {
    return (
      CONFIG.connect.radius +
      Math.min(CONFIG.connect.magnetBonusMax, p.kindCounts.magnet * CONFIG.connect.magnetBonusPerBot)
    );
  }

  infectReach(): number {
    return CONFIG.robot.coreRadius + CONFIG.robot.radius + CONFIG.infect.radiusExtra;
  }

  coreSpeed(p: Player): number {
    const c = CONFIG.core;
    const slow = Math.min(c.maxSizeSlow, p.followerCount * c.sizeSlowPerFollower);
    const k = CONFIG.kinds.speed;
    const fast = Math.min(k.coreSpeedBonusMax, p.kindCounts.speed * k.coreSpeedBonusPerBot);
    const boost = this.isBoosted(p) ? CONFIG.abilities.overclock.speedMult : 1;
    return c.baseSpeed * (1 - slow) * (1 + fast) * boost;
  }

  /** Smaller networks connect faster (comeback mechanic). */
  connectTimeSec(p: Player): number {
    let leader = 0;
    for (const q of this.players) leader = Math.max(leader, q.followerCount);
    const ratio = leader > 0 ? p.followerCount / leader : 1;
    const min = CONFIG.connect.underdogTimeFactorMin;
    const factor = min + (1 - min) * clamp(ratio, 0, 1);
    const boost = this.isBoosted(p) ? CONFIG.abilities.overclock.connectMult : 1;
    return (CONFIG.connect.timeSec * factor) / boost;
  }

  leader(): Player | null {
    let best: Player | null = null;
    for (const p of this.players) if (!best || this.score(p) > this.score(best)) best = p;
    return best;
  }

  getRanking(): RankEntry[] {
    const sorted = [...this.players].sort(
      (a, b) =>
        this.score(b) - this.score(a) ||
        b.stats.peak - a.stats.peak ||
        b.stats.converted - a.stats.converted ||
        b.stats.captured - a.stats.captured ||
        a.id - b.id,
    );
    return sorted.map((p, i) => ({
      playerId: p.id,
      name: p.name,
      rank: i + 1,
      robots: this.score(p),
      peak: p.stats.peak,
      converted: p.stats.converted,
      captured: p.stats.captured,
    }));
  }

  // ---------------------------------------------------------------- input

  /**
   * Validate and store a player's input. Anything malformed is sanitised;
   * the client can never move faster, spend energy it lacks, or bypass
   * cooldowns because those rules are enforced in step().
   */
  setInput(playerId: number, raw: unknown): boolean {
    const p = this.players[playerId];
    if (!p || p.isAI) return false;
    if (typeof raw !== 'object' || raw === null) return false;
    const o = raw as Record<string, unknown>;
    let mx = isFiniteNumber(o.mx) ? o.mx : 0;
    let my = isFiniteNumber(o.my) ? o.my : 0;
    const m = Math.hypot(mx, my);
    if (m > 1) {
      mx /= m;
      my /= m;
    }
    p.input = { mx, my, shield: o.shield === true, overclock: o.overclock === true };
    return true;
  }

  /** AI bot substitution (e.g. a human disconnects). */
  setAIControl(playerId: number, isAI: boolean): void {
    const p = this.players[playerId];
    if (!p) return;
    p.isAI = isAI;
    p.connected = !isAI;
    if (!isAI) p.input = { ...EMPTY_INPUT };
  }

  // ---------------------------------------------------------------- step

  step(): void {
    this.events.length = 0;
    if (this.phase === 'ended') return;

    for (const r of this.robots) {
      r.px = r.x;
      r.py = r.y;
    }

    if (this.phase === 'countdown') {
      this.moveNeutrals();
      this.rebuildGrid();
      this.tick++;
      if (this.tick >= this.countdownTicks) {
        this.phase = 'playing';
        this.events.push({ t: 'phase', phase: 'playing' });
      }
      return;
    }

    for (const p of this.players) {
      if (p.isAI) p.input = computeAIInput(this, p, this.aiMemory[p.id]!);
    }

    this.handleAbilities();
    this.handleRespawns();
    this.moveCores();
    this.moveFollowers();
    this.moveNeutrals();
    this.rebuildGrid();
    this.handleConnections();
    this.handleInfections();
    this.handleCrashes();
    this.handleEnergy();
    if (this.spawningEnabled) this.handleSpawning();
    if (this.eventsEnabled) this.handleArenaEvents();

    for (const p of this.players) p.stats.peak = Math.max(p.stats.peak, this.score(p));

    this.tick++;
    if (!this.frenzy && this.timeLeftSec <= CONFIG.match.frenzyLastSec) {
      this.frenzy = true;
      this.events.push({ t: 'frenzy' });
    }
    if (this.tick >= this.endTick) {
      this.phase = 'ended';
      this.events.push({ t: 'phase', phase: 'ended' });
    }
  }

  // ---------------------------------------------------------------- abilities

  private spend(p: Player, amount: number): boolean {
    if (amount < 0 || p.energy < amount) return false;
    p.energy = Math.max(0, p.energy - amount);
    return true;
  }

  private handleAbilities(): void {
    const sh = CONFIG.abilities.shield;
    const oc = CONFIG.abilities.overclock;
    for (const p of this.players) {
      const shieldEdge = p.input.shield && !p.prevShield;
      const boostEdge = p.input.overclock && !p.prevOverclock;
      p.prevShield = p.input.shield;
      p.prevOverclock = p.input.overclock;
      if (!p.alive) continue;

      if (shieldEdge) {
        if (this.tick < p.shieldReadyAt) this.events.push({ t: 'denied', player: p.id, reason: 'cooldown' });
        else if (!this.spend(p, sh.cost)) this.events.push({ t: 'denied', player: p.id, reason: 'energy' });
        else {
          const bonus = Math.min(sh.shieldBotBonusMaxSec, p.kindCounts.shield * sh.shieldBotBonusSec);
          p.shieldUntil = this.tick + secToTicks(sh.durationSec + bonus);
          p.shieldReadyAt = this.tick + secToTicks(sh.cooldownSec);
          this.events.push({ t: 'shield', player: p.id });
        }
      }
      if (boostEdge) {
        if (this.tick < p.boostReadyAt) this.events.push({ t: 'denied', player: p.id, reason: 'cooldown' });
        else if (!this.spend(p, oc.cost)) this.events.push({ t: 'denied', player: p.id, reason: 'energy' });
        else {
          p.boostUntil = this.tick + secToTicks(oc.durationSec);
          p.boostReadyAt = this.tick + secToTicks(oc.cooldownSec);
          this.events.push({ t: 'overclock', player: p.id });
        }
      }
    }
  }

  private handleRespawns(): void {
    for (const p of this.players) {
      if (p.alive || this.tick < p.respawnAtTick) continue;
      const spot = this.safestSpawn(p);
      const c = this.core(p);
      c.x = c.px = spot.x;
      c.y = c.py = spot.y;
      c.vx = c.vy = 0;
      c.active = true;
      c.changedTick = this.tick;
      p.alive = true;
      p.shieldUntil = this.tick + secToTicks(CONFIG.crash.spawnShieldSec);
      p.crashBy = -1;
      p.crashProgress = 0;
      this.events.push({ t: 'respawn', player: p.id });
    }
  }

  private safestSpawn(p: Player): { x: number; y: number } {
    let best = this.arena.playerSpawns[0]!;
    let bestScore = -1;
    for (const s of this.arena.playerSpawns) {
      let minD = Infinity;
      for (const q of this.players) {
        if (q.id === p.id || !q.alive) continue;
        const c = this.core(q);
        minD = Math.min(minD, dist2(s.x, s.y, c.x, c.y));
      }
      if (minD > bestScore) {
        bestScore = minD;
        best = s;
      }
    }
    return best;
  }

  // ---------------------------------------------------------------- movement

  private collideStatic(r: Robot, radius: number): void {
    for (const o of this.arena.obstacles) resolveCircleRect(r, radius, o);
    r.x = clamp(r.x, radius, this.arena.width - radius);
    r.y = clamp(r.y, radius, this.arena.height - radius);
  }

  private moveCores(): void {
    const k = 1 - Math.exp(-CONFIG.core.accel * DT);
    for (const p of this.players) {
      if (!p.alive) continue;
      const c = this.core(p);
      const sp = this.coreSpeed(p);
      c.vx += (p.input.mx * sp - c.vx) * k;
      c.vy += (p.input.my * sp - c.vy) * k;
      c.x += c.vx * DT;
      c.y += c.vy * DT;
      this.collideStatic(c, CONFIG.robot.coreRadius);
    }
  }

  private moveFollowers(): void {
    const gain = CONFIG.robot.followerGain;
    const rad = CONFIG.robot.radius;
    for (const p of this.players) {
      if (!p.alive || p.followerCount === 0) continue;
      const c = this.core(p);
      const maxSp = this.coreSpeed(p) + CONFIG.robot.followerMaxSpeedBonus;
      for (let s = 0; s < p.followerCount; s++) {
        const r = this.byId.get(p.slots[s]!)!;
        const tx = clamp(c.x + SLOT_X[s]!, rad, this.arena.width - rad);
        const ty = clamp(c.y + SLOT_Y[s]!, rad, this.arena.height - rad);
        let vx = (tx - r.x) * gain;
        let vy = (ty - r.y) * gain;
        const m = Math.hypot(vx, vy);
        if (m > maxSp) {
          vx = (vx / m) * maxSp;
          vy = (vy / m) * maxSp;
        }
        r.vx = vx;
        r.vy = vy;
        r.x += vx * DT;
        r.y += vy * DT;
      }
    }
  }

  private moveNeutrals(): void {
    const sp = CONFIG.robot.neutralSpeed;
    const rad = CONFIG.robot.radius;
    const k = 1 - Math.exp(-3 * DT);
    for (const r of this.robots) {
      if (r.role !== 'neutral' || !r.active) continue;
      if (this.tick < r.stunUntil) {
        r.vx *= 0.9;
        r.vy *= 0.9;
      } else {
        r.wanderAngle += this.rng.range(-0.3, 0.3);
        r.vx += (Math.cos(r.wanderAngle) * sp - r.vx) * k;
        r.vy += (Math.sin(r.wanderAngle) * sp - r.vy) * k;
      }
      r.x += r.vx * DT;
      r.y += r.vy * DT;
      const bx = r.x;
      const by = r.y;
      this.collideStatic(r, rad);
      if (bx !== r.x || by !== r.y) r.wanderAngle += Math.PI * 0.75;
    }
  }

  private rebuildGrid(): void {
    this.grid.clear();
    for (const r of this.robots) if (r.active) this.grid.insert(r);
  }

  // ---------------------------------------------------------------- network ops

  private addFollower(p: Player, r: Robot): boolean {
    if (p.followerCount >= MAX_SLOTS) return false;
    r.role = 'follower';
    r.owner = p.id;
    r.slot = p.followerCount;
    p.slots[r.slot] = r.id;
    p.followerCount++;
    p.kindCounts[r.kind]++;
    r.connectBy = -1;
    r.connectProgress = 0;
    r.stunUntil = 0;
    r.changedTick = this.tick;
    return true;
  }

  /** Remove a follower keeping slots compact: the last follower fills the hole. */
  private removeFollower(p: Player, r: Robot): void {
    const s = r.slot;
    const last = p.followerCount - 1;
    if (s < 0 || s > last || p.slots[s] !== r.id) throw new Error(`removeFollower: robot ${r.id} not in player ${p.id}`);
    if (s !== last) {
      const moved = this.byId.get(p.slots[last]!)!;
      p.slots[s] = moved.id;
      moved.slot = s;
    }
    p.slots[last] = -1;
    p.followerCount--;
    p.kindCounts[r.kind]--;
    r.slot = -1;
  }

  private makeNeutral(r: Robot, stunTicks: number, vx: number, vy: number): void {
    r.role = 'neutral';
    r.owner = NEUTRAL;
    r.slot = -1;
    r.connectBy = -1;
    r.connectProgress = 0;
    r.stunUntil = this.tick + stunTicks;
    r.vx = vx;
    r.vy = vy;
    r.changedTick = this.tick;
  }

  // ---------------------------------------------------------------- recruitment

  private readonly candBy = new Map<number, { p: number; d2: number }>();

  private handleConnections(): void {
    const cand = this.candBy;
    cand.clear();
    for (const p of this.players) {
      if (!p.alive || p.followerCount >= MAX_SLOTS) continue;
      const c = this.core(p);
      const radius = this.connectRadius(p);
      this.grid.query(c.x, c.y, radius, (r, d2) => {
        if (r.role !== 'neutral' || this.tick < r.stunUntil) return;
        const cur = cand.get(r.id);
        if (!cur || d2 < cur.d2 || (d2 === cur.d2 && p.id < cur.p)) cand.set(r.id, { p: p.id, d2 });
      });
    }
    for (const r of this.robots) {
      if (r.role !== 'neutral') continue;
      const c = cand.get(r.id);
      if (!c) {
        if (r.connectProgress > 0) r.connectProgress = Math.max(0, r.connectProgress - DT * 3);
        if (r.connectProgress === 0) r.connectBy = -1;
        continue;
      }
      const p = this.players[c.p]!;
      if (r.connectBy !== p.id) {
        r.connectBy = p.id;
        r.connectProgress = 0;
      }
      r.connectProgress += DT / this.connectTimeSec(p);
      if (r.connectProgress >= 1 && this.addFollower(p, r)) {
        p.stats.captured++;
        this.events.push({ t: 'connect', robot: r.id, player: p.id });
      }
    }
  }

  // ---------------------------------------------------------------- infection

  private handleInfections(): void {
    const reach = this.infectReach();
    const completions: Player[] = [];

    for (const a of this.players) {
      if (!a.alive || this.isShielded(a)) {
        a.infectTarget = -1;
        a.infectProgress = 0;
        continue;
      }
      const c = this.core(a);
      let target: Robot | null = null;
      let bestD2 = Infinity;
      this.grid.query(c.x, c.y, reach, (r, d2) => {
        if (r.role !== 'follower' || r.owner === a.id || r.owner === NEUTRAL) return;
        if (this.tick < r.immuneUntil) return;
        if (d2 < bestD2 || (d2 === bestD2 && target && r.id < target.id)) {
          bestD2 = d2;
          target = r;
        }
      });
      const t = target as Robot | null;
      if (!t) {
        a.infectTarget = -1;
        a.infectProgress = 0;
        continue;
      }
      if (a.infectTarget !== t.id) {
        a.infectTarget = t.id;
        a.infectProgress = 0;
      }
      const defender = this.players[t.owner]!;
      if (this.isShielded(defender)) {
        if (a.infectProgress > 0.25) {
          defender.stats.defenses++;
          this.events.push({ t: 'defense', player: defender.id });
        }
        a.infectProgress = 0;
        continue;
      }
      const time = CONFIG.infect.timeSec * (t.kind === 'shield' ? CONFIG.kinds.shield.infectTimeMult : 1);
      a.infectProgress += DT / time;
      if (a.infectProgress >= 1) {
        if (a.energy >= CONFIG.infect.cost) completions.push(a);
        else {
          a.infectProgress = 1;
          if (this.tick % CONFIG.tickRate === 0) this.events.push({ t: 'lowEnergy', player: a.id });
        }
      }
    }

    if (completions.length === 0) return;
    // Simultaneous attempts on the same robot: highest progress wins, then lowest id.
    completions.sort((x, y) => y.infectProgress - x.infectProgress || x.id - y.id);
    const claimed = new Set<number>();
    for (const a of completions) {
      const t = this.byId.get(a.infectTarget);
      a.infectProgress = 0;
      a.infectTarget = -1;
      if (!t || claimed.has(t.id)) continue;
      if (t.role !== 'follower' || t.owner === a.id || t.owner === NEUTRAL) continue;
      if (this.tick < t.immuneUntil || !a.alive) continue;
      claimed.add(t.id);
      this.convert(t, a);
    }
  }

  /** Convert an enemy follower to the attacker, with a capped chain reaction. */
  private convert(t: Robot, a: Player): void {
    const d = this.players[t.owner]!;
    if (!this.spend(a, CONFIG.infect.cost)) return;

    const chainIds: number[] = [];
    if (this.tick >= a.chainReadyAt) {
      const ch = CONFIG.chain;
      const queue: { slot: number; x: number; y: number; depth: number }[] = [{ slot: t.slot, x: t.x, y: t.y, depth: 0 }];
      const range2 = ch.range * ch.range;
      while (queue.length > 0 && chainIds.length < ch.maxTotal) {
        const node = queue.shift()!;
        let taken = 0;
        for (const cs of childrenOfSlot(node.slot)) {
          if (chainIds.length >= ch.maxTotal || (node.depth === 0 && taken >= ch.maxDirect)) break;
          if (cs >= d.followerCount) continue;
          const cr = this.byId.get(d.slots[cs]!)!;
          if (cr.kind === 'shield' || this.tick < cr.immuneUntil) continue;
          if (dist2(cr.x, cr.y, node.x, node.y) > range2) continue;
          chainIds.push(cr.id);
          taken++;
          queue.push({ slot: cs, x: cr.x, y: cr.y, depth: node.depth + 1 });
        }
      }
    }

    const immune = this.tick + secToTicks(CONFIG.infect.immunitySec);
    this.removeFollower(d, t);
    this.addFollower(a, t);
    t.immuneUntil = immune;
    a.stats.converted++;
    d.stats.lost++;
    this.events.push({ t: 'convert', robot: t.id, from: d.id, to: a.id });

    let chained = 0;
    for (const id of chainIds) {
      const cr = this.byId.get(id)!;
      if (cr.owner !== d.id || cr.role !== 'follower') continue;
      this.removeFollower(d, cr);
      d.stats.lost++;
      chained++;
      if (this.spend(a, CONFIG.chain.energyPerRobot) && this.addFollower(a, cr)) {
        cr.immuneUntil = immune;
        a.stats.converted++;
        this.events.push({ t: 'convert', robot: cr.id, from: d.id, to: a.id });
      } else {
        const ang = Math.atan2(cr.y - t.y, cr.x - t.x);
        this.makeNeutral(cr, secToTicks(CONFIG.neutrals.stunSec), Math.cos(ang) * 120, Math.sin(ang) * 120);
        this.events.push({ t: 'drop', robot: cr.id, from: d.id });
      }
    }
    if (chained > 0) {
      a.chainReadyAt = this.tick + secToTicks(CONFIG.chain.cooldownSec);
      a.stats.bestChain = Math.max(a.stats.bestChain, chained + 1);
      this.events.push({ t: 'chain', player: a.id, count: chained + 1, x: t.x, y: t.y });
    }
  }

  // ---------------------------------------------------------------- core crash

  private handleCrashes(): void {
    const reach = CONFIG.robot.coreRadius * 2 + 10;
    const reach2 = reach * reach;
    for (const d of this.players) {
      if (!d.alive) continue;
      const dc = this.core(d);
      let attacker: Player | null = null;
      let bestD2 = Infinity;
      for (const a of this.players) {
        if (a.id === d.id || !a.alive || this.isShielded(a)) continue;
        if (a.followerCount < d.followerCount + CONFIG.crash.sizeAdvantage) continue;
        const ac = this.core(a);
        const d2 = dist2(ac.x, ac.y, dc.x, dc.y);
        if (d2 <= reach2 && d2 < bestD2) {
          bestD2 = d2;
          attacker = a;
        }
      }
      if (attacker && this.isShielded(d)) {
        if (d.crashProgress > 0.3) {
          d.stats.defenses++;
          this.events.push({ t: 'defense', player: d.id });
        }
        d.crashProgress = 0;
        d.crashBy = -1;
      } else if (attacker) {
        if (d.crashBy !== attacker.id) {
          d.crashBy = attacker.id;
          d.crashProgress = 0;
        }
        d.crashProgress += DT / CONFIG.crash.timeSec;
        if (d.crashProgress >= 1) this.crashCore(d, attacker);
      } else {
        d.crashProgress = Math.max(0, d.crashProgress - DT * 2);
        if (d.crashProgress === 0) d.crashBy = -1;
      }
    }
  }

  private crashCore(d: Player, a: Player): void {
    const c = this.core(d);
    const lost = d.followerCount;
    const ids = d.slots.slice(0, d.followerCount);
    const stun = secToTicks(CONFIG.crash.scatterStunSec);
    for (const id of ids) {
      const r = this.byId.get(id)!;
      const ang = Math.atan2(r.y - c.y, r.x - c.x) + this.rng.range(-0.4, 0.4);
      const sp = CONFIG.crash.scatterSpeed * this.rng.range(0.5, 1);
      r.slot = -1;
      this.makeNeutral(r, stun, Math.cos(ang) * sp, Math.sin(ang) * sp);
      this.events.push({ t: 'drop', robot: r.id, from: d.id });
    }
    d.slots.fill(-1);
    d.followerCount = 0;
    d.kindCounts = emptyKindCounts();
    d.alive = false;
    d.respawnAtTick = this.tick + secToTicks(CONFIG.crash.respawnSec);
    d.infectTarget = -1;
    d.infectProgress = 0;
    d.crashBy = -1;
    d.crashProgress = 0;
    d.shieldUntil = 0;
    d.boostUntil = 0;
    d.stats.crashesTaken++;
    d.stats.lost += lost;
    a.stats.crashesDealt++;
    c.active = false;
    c.vx = c.vy = 0;
    c.changedTick = this.tick;
    this.events.push({ t: 'crash', victim: d.id, by: a.id, x: c.x, y: c.y, lost });
  }

  // ---------------------------------------------------------------- energy

  private handleEnergy(): void {
    const e = CONFIG.energy;
    const surge = this.tick < this.surgeUntil ? CONFIG.events.surge.regenMult : 1;
    for (const p of this.players) {
      if (!p.alive) continue;
      const c = this.core(p);
      let regen = e.regenPerSec;
      for (const pad of this.arena.pads) {
        if (dist2(c.x, c.y, pad.x, pad.y) <= pad.r * pad.r) {
          regen += e.padRegenPerSec;
          break;
        }
      }
      p.energy = clamp(p.energy + regen * surge * DT, 0, e.max);
    }
  }

  // ---------------------------------------------------------------- spawning

  private neutralCount(): number {
    let n = 0;
    for (const r of this.robots) if (r.role === 'neutral') n++;
    return n;
  }

  private pickKind(): RobotKind {
    const w = CONFIG.neutrals.kindWeights;
    return this.rng.weighted(ROBOT_KINDS, ROBOT_KINDS.map((k) => w[k]));
  }

  private spawnNeutralRandom(): void {
    const pad = 60;
    for (let tries = 0; tries < 20; tries++) {
      const x = this.rng.range(pad, this.arena.width - pad);
      const y = this.rng.range(pad, this.arena.height - pad);
      const blocked = this.arena.obstacles.some((o) => x > o.x - 14 && x < o.x + o.w + 14 && y > o.y - 14 && y < o.y + o.h + 14);
      const nearCore = this.players.some((p) => dist2(this.core(p).x, this.core(p).y, x, y) < 200 * 200);
      if (!blocked && !nearCore) {
        this.createRobot(this.pickKind(), x, y);
        return;
      }
    }
  }

  private handleSpawning(): void {
    const n = this.neutrals();
    const target = this.frenzy ? n.frenzyTarget : n.target;
    const rate = this.frenzy ? n.frenzySpawnPerSec : n.spawnPerSec;
    const cap = n.maxRobots - n.eventReserve;
    if (this.neutralCount() >= target || this.robots.length >= cap) {
      this.spawnAcc = 0;
      return;
    }
    this.spawnAcc += rate * DT;
    while (this.spawnAcc >= 1 && this.robots.length < cap) {
      this.spawnAcc -= 1;
      this.spawnAtSpawner();
    }
  }

  private neutrals(): typeof CONFIG.neutrals {
    return CONFIG.neutrals;
  }

  /** Spawners far from the leader are favoured; spawners next to a core are avoided. */
  private spawnAtSpawner(): void {
    const lead = this.leader();
    const lc = lead && lead.alive ? this.core(lead) : null;
    const weights = this.arena.spawners.map((s) => {
      let w = 1;
      if (lc) w += Math.sqrt(dist2(s.x, s.y, lc.x, lc.y)) / 500;
      for (const p of this.players) {
        if (!p.alive) continue;
        const c = this.core(p);
        if (dist2(s.x, s.y, c.x, c.y) < 150 * 150) w *= 0.15;
      }
      return w;
    });
    const s = this.rng.weighted(this.arena.spawners, weights);
    const r = this.createRobot(this.pickKind(), s.x + this.rng.range(-20, 20), s.y + this.rng.range(-20, 20));
    r.stunUntil = this.tick + secToTicks(0.4);
  }

  // ---------------------------------------------------------------- arena events

  private handleArenaEvents(): void {
    const ev = CONFIG.events;
    if (!this.arenaEvent) {
      if (this.tick < this.nextEventTick) return;
      if (this.tick > this.endTick - secToTicks(12)) {
        this.nextEventTick = Infinity;
        return;
      }
      const types: ArenaEventType[] = ['migration', 'surge', 'rareDrop'];
      const weights = types.map((t) => (t === this.lastEventType ? 0.2 : t === 'migration' ? 1.4 : 1));
      const type = this.rng.weighted(types, weights);
      // Favour nodes far from the leader so events don't systematically feed the strongest.
      const lead = this.leader();
      const lc = lead && lead.alive ? this.core(lead) : null;
      const node = this.rng.weighted(
        this.arena.eventNodes,
        this.arena.eventNodes.map((n) => (lc ? Math.pow(Math.sqrt(dist2(n.x, n.y, lc.x, lc.y)) / 300, 2) + 0.3 : 1)),
      );
      const duration = type === 'migration' ? ev.migration.durationSec : type === 'surge' ? ev.surge.durationSec : ev.rareDrop.durationSec;
      const startTick = this.tick + secToTicks(ev.warningSec);
      this.arenaEvent = {
        type,
        x: node.x,
        y: node.y,
        phase: 'warning',
        warnTick: this.tick,
        startTick,
        endTick: startTick + secToTicks(duration),
        spawned: 0,
      };
      this.lastEventType = type;
      this.events.push({ t: 'arenaWarn', type, x: node.x, y: node.y });
      return;
    }

    const a = this.arenaEvent;
    if (a.phase === 'warning') {
      if (this.tick < a.startTick) return;
      a.phase = 'active';
      this.events.push({ t: 'arenaStart', type: a.type, x: a.x, y: a.y });
      if (a.type === 'surge') this.surgeUntil = a.endTick;
      if (a.type === 'rareDrop') {
        const rare: RobotKind[] = ['speed', 'shield', 'magnet'];
        for (let i = 0; i < ev.rareDrop.count && this.robots.length < CONFIG.neutrals.maxRobots; i++) {
          this.burstSpawn(a, this.rng.pick(rare));
        }
      }
    }
    if (a.type === 'migration') {
      const total = a.endTick - a.startTick;
      const want = Math.min(ev.migration.count, Math.ceil(((this.tick - a.startTick + 1) / total) * ev.migration.count));
      while (a.spawned < want && this.robots.length < CONFIG.neutrals.maxRobots) this.burstSpawn(a, this.pickKind());
    }
    if (this.tick >= a.endTick) {
      this.events.push({ t: 'arenaEnd', type: a.type });
      this.arenaEvent = null;
      this.nextEventTick = this.tick + secToTicks(this.rng.range(ev.minGapSec, ev.maxGapSec));
    }
  }

  private burstSpawn(a: ArenaEvent, kind: RobotKind): void {
    const ang = this.rng.range(0, Math.PI * 2);
    const r = this.createRobot(kind, a.x, a.y);
    const sp = this.rng.range(70, 150);
    r.vx = Math.cos(ang) * sp;
    r.vy = Math.sin(ang) * sp;
    r.stunUntil = this.tick + secToTicks(0.5);
    this.collideStatic(r, CONFIG.robot.radius);
    a.spawned++;
  }

  // ---------------------------------------------------------------- diagnostics

  /** Compact deterministic fingerprint of the state (desync detection, tests). */
  hash(): string {
    let h = 0x811c9dc5;
    const mix = (v: number): void => {
      h ^= v | 0;
      h = Math.imul(h, 0x01000193) >>> 0;
    };
    mix(this.tick);
    for (const r of this.robots) {
      mix(r.id);
      mix(r.owner + 1);
      mix(Math.round(r.x * 10));
      mix(Math.round(r.y * 10));
    }
    for (const p of this.players) {
      mix(Math.round(p.energy * 100));
      mix(p.followerCount);
    }
    return h.toString(16);
  }

  /** Returns a list of violated invariants (empty when the state is valid). */
  checkInvariants(): string[] {
    const errors: string[] = [];
    const seen = new Set<number>();
    if (this.robots.length > CONFIG.neutrals.maxRobots) errors.push(`robot cap exceeded: ${this.robots.length}`);
    for (const p of this.players) {
      if (!Number.isFinite(p.energy) || p.energy < 0 || p.energy > CONFIG.energy.max) errors.push(`player ${p.id} energy ${p.energy}`);
      const core = this.byId.get(p.coreId);
      if (!core || core.role !== 'core' || core.owner !== p.id) errors.push(`player ${p.id} core invalid`);
      if (core && core.active !== p.alive) errors.push(`player ${p.id} core active/alive mismatch`);
      const counts = emptyKindCounts();
      for (let s = 0; s < MAX_SLOTS; s++) {
        const id = p.slots[s]!;
        if (s >= p.followerCount) {
          if (id !== -1) errors.push(`player ${p.id} slot ${s} should be empty`);
          continue;
        }
        const r = this.byId.get(id);
        if (!r) {
          errors.push(`player ${p.id} slot ${s} unknown robot ${id}`);
          continue;
        }
        if (seen.has(id)) errors.push(`robot ${id} owned twice`);
        seen.add(id);
        if (r.owner !== p.id || r.role !== 'follower' || r.slot !== s) errors.push(`robot ${id} ownership mismatch`);
        counts[r.kind]++;
      }
      for (const k of ROBOT_KINDS) if (counts[k] !== p.kindCounts[k]) errors.push(`player ${p.id} kindCounts.${k}`);
    }
    for (const r of this.robots) {
      if (r.owner < NEUTRAL || r.owner >= this.players.length) errors.push(`robot ${r.id} bad owner ${r.owner}`);
      if (r.role === 'follower' && !seen.has(r.id)) errors.push(`follower ${r.id} not in any slot list`);
      if (r.role === 'neutral' && (r.owner !== NEUTRAL || r.slot !== -1)) errors.push(`neutral ${r.id} inconsistent`);
      if (!Number.isFinite(r.x) || !Number.isFinite(r.y)) errors.push(`robot ${r.id} NaN position`);
    }
    return errors;
  }

  /** Testing hook: run a callback with privileged access to internals. */
  debug(): {
    addFollower: (p: Player, r: Robot) => boolean;
    spawnNeutral: (kind: RobotKind, x: number, y: number) => Robot;
    convert: (t: Robot, a: Player) => void;
  } {
    return {
      addFollower: (p, r) => this.addFollower(p, r),
      spawnNeutral: (kind, x, y) => this.createRobot(kind, x, y),
      convert: (t, a) => this.convert(t, a),
    };
  }
}
