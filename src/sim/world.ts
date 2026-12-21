/**
 * Authoritative game simulation (Milestone 2: city action).
 *
 * Pure TypeScript: no DOM, no timers, no Math.random(). The same code runs in
 * the browser (local mode) and is designed to run inside an authoritative
 * server room. Clients only send PlayerInput; everything else is decided here.
 *
 * World owns the state and orchestrates the systems (movement, recruitment,
 * hacking, combat, evolution, buildings, events) in a fixed order each tick.
 */
import { CONFIG, DT, secToTicks, UNIT_CLASSES, type TierSpec, type UnitClass, type WeaponId } from '../shared/config.ts';
import { clamp, dist2, isFiniteNumber } from '../shared/math.ts';
import { deriveSeed, Rng } from '../shared/rng.ts';
import {
  NEUTRAL,
  type ArenaEvent,
  type Building,
  type GameEvent,
  type MatchPhase,
  type PersonalityKind,
  type Player,
  type PlayerInput,
  type Projectile,
  type RankEntry,
  type Unit,
  BUFFS,
  type Pickup,
  type Portal,
} from '../shared/types.ts';
import { autoTarget } from './combat.ts';
import { buffActive, choosePortals, stepChaos } from './chaos.ts';
import { computeAIInput, createAIMemory, type AgentBrain, type AIMemory } from '../ai/commander-ai.ts';
import { DIFFICULTY_PROFILES, PUBLIC_DIFFICULTY, SKILL_PROFILES, type AIProfile, type Difficulty, type SkillLevel } from '../ai/difficulty.ts';
import { StaticWorld } from './collision.ts';
import { layoutFormation, updateLinks } from './formation.ts';
import { createCity, type CityMap } from './map.ts';
import { NavGrid } from './nav.ts';
import { SpatialGrid } from './spatial.ts';
import { stepCombat, killCommander } from './combat.ts';
import { stepHacking } from './hacking.ts';
import { createBuildings, energyBonus, stepBuildings } from './buildings.ts';
import { stepEvents } from './events.ts';
import { addMega, megaPulse } from './mega.ts';

export interface PlayerSetup {
  name: string;
  isAI: boolean;
  personality?: PersonalityKind;
  /** AI Lab custom agent (agent-vs-agent arena only, never in human matches). */
  brain?: AgentBrain;
  /** Automated balancing only: an AI that plays like a human of this skill and counts as a human seat. */
  simSkill?: SkillLevel;
}

export interface WorldOptions {
  seed: number;
  players: PlayerSetup[];
  durationSec?: number;
  countdownSec?: number;
  /** Scenario/test hooks; defaults reproduce the real match. */
  initialNeutrals?: number;
  disableSpawning?: boolean;
  disableEvents?: boolean;
  disableBuildings?: boolean;
  disablePortals?: boolean;
  disablePickups?: boolean;
  /** AI difficulty (solo / private rooms). Default COMMANDER (public matches). */
  difficulty?: Difficulty;
}

const EMPTY_INPUT: PlayerInput = { mx: 0, my: 0, ax: 0, ay: 0, fire: false, hack: false, shield: false, dash: false };

export function emptyClassCounts(): Record<UnitClass, number> {
  return { worker: 0, soldier: 0, hacker: 0, guardian: 0, medic: 0, golden: 0 };
}

const PERSONALITIES: PersonalityKind[] = ['aggressive', 'expansionist', 'hacker', 'defender', 'opportunist'];

/** Shared static data (map, collision index, nav graph) built once per process. */
let STATIC: { map: CityMap; world: StaticWorld; nav: NavGrid } | null = null;
export function getStatic(): { map: CityMap; world: StaticWorld; nav: NavGrid } {
  if (!STATIC) {
    const map = createCity();
    const world = new StaticWorld(map);
    STATIC = { map, world, nav: new NavGrid(world) };
  }
  return STATIC;
}

export class World {
  readonly seed: number;
  readonly difficulty: Difficulty;
  private readonly simSkills: (SkillLevel | undefined)[] = [];
  readonly rng: Rng;
  readonly map: CityMap;
  readonly statics: StaticWorld;
  readonly nav: NavGrid;
  readonly grid: SpatialGrid;

  tick = 0;
  phase: MatchPhase = 'countdown';
  readonly countdownTicks: number;
  readonly matchTicks: number;
  readonly endTick: number;
  finalAssault = false;
  overload = false;

  units: Unit[] = [];
  private readonly byId = new Map<number, Unit>();
  private nextId = 1;
  readonly players: Player[] = [];
  readonly aiMemory: AIMemory[] = [];
  readonly projectiles: Projectile[];
  projCursor = 0;
  readonly buildings: Building[];
  readonly flow: Float32Array[] = [];

  arenaEvent: ArenaEvent | null = null;
  /** v0.4.3 interactive map elements. */
  portals: Portal[] = [];
  pickups: Pickup[] = [];
  pickupSeq = 0;
  nextCrateTick = 0;
  nextCapsuleTick = 0;
  finalObjectiveTick = Number.POSITIVE_INFINITY;
  finalObjectiveDone = false;
  readonly portalsEnabled: boolean;
  readonly pickupsEnabled: boolean;
  nextEventTick: number;
  lastEventType: string | null = null;
  eventSeq = 0;
  private spawnAcc = 0;
  private readonly spawningEnabled: boolean;
  readonly eventsEnabled: boolean;
  readonly buildingsEnabled: boolean;

  /** Presentation events produced during the last step() call. */
  readonly events: GameEvent[] = [];
  /** Online client mirror only: coarse army radar from the server (x/10, y/10, owner). */
  radar: number[] | null = null;

  constructor(opts: WorldOptions) {
    if (opts.players.length < 1 || opts.players.length > CONFIG.match.maxPlayers) {
      throw new Error(`World: player count must be 1..${CONFIG.match.maxPlayers}`);
    }
    this.seed = opts.seed >>> 0;
    this.difficulty = opts.difficulty ?? PUBLIC_DIFFICULTY;
    this.rng = new Rng(this.seed);
    const st = getStatic();
    this.map = st.map;
    this.statics = st.world;
    this.nav = st.nav;
    this.grid = new SpatialGrid(this.map.width, this.map.height, 64);
    this.countdownTicks = secToTicks(opts.countdownSec ?? CONFIG.match.countdownSec);
    this.matchTicks = secToTicks(opts.durationSec ?? CONFIG.match.durationSec);
    this.endTick = this.countdownTicks + this.matchTicks;
    this.nextEventTick = this.countdownTicks + secToTicks(CONFIG.events.firstAtSec);
    this.spawningEnabled = !opts.disableSpawning;
    this.eventsEnabled = !opts.disableEvents;
    this.buildingsEnabled = !opts.disableBuildings;
    this.portalsEnabled = !opts.disablePortals;
    this.pickupsEnabled = !opts.disablePickups && this.spawningEnabled;
    if (this.countdownTicks === 0) this.phase = 'playing';

    this.projectiles = Array.from({ length: CONFIG.projectilePool }, () => ({
      active: false,
      owner: -1,
      weapon: 'pulse' as WeaponId,
      x: 0,
      y: 0,
      px: 0,
      py: 0,
      vx: 0,
      vy: 0,
      dmg: 0,
      dieTick: 0,
      splash: 0,
      emp: 0,
    }));
    this.buildings = this.buildingsEnabled ? createBuildings(this) : [];
    if (this.portalsEnabled) this.portals = choosePortals(this);
    const K = CONFIG.chaos;
    this.nextCrateTick = this.countdownTicks + secToTicks(this.rng.range(K.crates.firstSec[0], K.crates.firstSec[1]));
    this.nextCapsuleTick = this.countdownTicks + secToTicks(this.rng.range(K.capsules.firstSec[0], K.capsules.firstSec[1]));
    this.finalObjectiveTick = this.endTick - secToTicks(K.finalObjectiveLeftSec + CONFIG.events.announceSec);

    opts.players.forEach((setup, i) => this.addPlayer(setup, i));
    const initial = opts.initialNeutrals ?? CONFIG.neutrals.initial;
    for (let i = 0; i < initial; i++) this.spawnNeutral(true);
    this.placeStarterNeutrals();
    this.rebuildGrid();
  }

  // ------------------------------------------------------------------ setup

  private addPlayer(setup: PlayerSetup, id: number): void {
    const spawn = this.map.playerSpawns[id % this.map.playerSpawns.length]!;
    const t0 = CONFIG.tiers[0]!;
    const core = this.createUnit('worker', spawn.x, spawn.y);
    core.role = 'commander';
    core.owner = id;
    core.hp = core.maxHp = t0.hp;
    core.radius = t0.radius;
    const toCenter = Math.atan2(this.map.height / 2 - spawn.y, this.map.width / 2 - spawn.x);
    core.angle = core.aim = toCenter;
    const p: Player = {
      id,
      name: setup.name,
      isAI: setup.isAI,
      humanSeat: !setup.isAI || !!setup.simSkill,
      connected: !setup.isAI,
      personality: setup.personality ?? PERSONALITIES[id % PERSONALITIES.length]!,
      coreId: core.id,
      alive: true,
      respawnAtTick: 0,
      energy: CONFIG.energy.start,
      shieldUntil: 0,
      shieldReadyAt: 0,
      dashUntil: 0,
      dashReadyAt: 0,
      dashX: 0,
      dashY: 0,
      followers: [],
      followerCount: 0,
      classCounts: emptyClassCounts(),
      tier: 0,
      tierDownSince: -1,
      weaponReady: {},
      weaponOverride: null,
      weaponOverrideUntil: 0,
      input: { ...EMPTY_INPUT },
      prevHack: false,
      prevShield: false,
      prevDash: false,
      megaCharge: 0,
      prevMega: false,
      aimAngle: toCenter,
      lastAimTick: -1000,
      lastFireTick: -1000,
      lastMoveAngle: toCenter,
      hackTarget: -1,
      hackProgress: 0,
      hackLostTicks: 0,
      hackReadyAt: 0,
      chainReadyAt: 0,
      lastDamageTick: -1000,
      lastDamagedBy: -1,
      autoTargetId: -1,
      buffs: BUFFS.map(() => 0),
      portalId: -1,
      portalStart: 0,
      portalReadyAt: 0,
      teleportTick: -1000,
      formAngle: toCenter,
      formMode: 'explore',
      bounty: false,
      stats: {
        recruited: 0,
        stolen: 0,
        destroyed: 0,
        lost: 0,
        kills: 0,
        deaths: 0,
        buildingsCaptured: 0,
        eventsWon: 0,
        highestTier: 0,
        peak: 1,
        bestChain: 0,
        defenses: 0,
        damageDealt: 0,
        pickups: 0,
        megaPulses: 0,
      },
    };
    this.players.push(p);
    this.aiMemory.push(createAIMemory(deriveSeed(this.seed, 1000 + id), setup.brain));
    this.simSkills[id] = setup.simSkill;
    this.flow.push(this.nav.flowField(spawn.x, spawn.y));
  }

  createUnit(cls: UnitClass, x: number, y: number): Unit {
    const spec = CONFIG.classes[cls];
    const u: Unit = {
      id: this.nextId++,
      cls,
      role: 'neutral',
      owner: NEUTRAL,
      active: true,
      x,
      y,
      px: x,
      py: y,
      vx: 0,
      vy: 0,
      angle: this.rng.range(-Math.PI, Math.PI),
      aim: 0,
      hp: spec.hp,
      maxHp: spec.hp,
      radius: spec.radius,
      slot: -1,
      link: -1,
      tx: x,
      ty: y,
      connectBy: -1,
      connectProgress: 0,
      immuneUntil: 0,
      empImmuneUntil: 0,
      stunUntil: 0,
      fireReadyAt: 0,
      targetId: -1,
      healId: -1,
      lastHitTick: -1000,
      bornTick: this.tick,
      changedTick: this.tick,
      gx: x,
      gy: y,
      stuckTicks: 0,
      farTicks: 0,
      armed: false,
      odo: 0,
    };
    u.aim = u.angle;
    this.units.push(u);
    this.byId.set(u.id, u);
    return u;
  }

  // ------------------------------------------------------------------ online mirror (client only)

  /** Create or fetch a unit with a server-assigned id (client-side mirror of the authoritative world). */
  mirrorUnit(id: number, cls: UnitClass, x: number, y: number): Unit {
    let u = this.byId.get(id);
    if (u) return u;
    u = this.createUnit(cls, x, y);
    this.byId.delete(u.id);
    u.id = id;
    this.byId.set(id, u);
    this.nextId = Math.max(this.nextId, id + 1);
    return u;
  }

  /** Drop mirrored units that the server no longer reports. */
  mirrorPrune(keep: Set<number>): void {
    let removed = false;
    for (const u of this.units) {
      if (!keep.has(u.id) && u.role !== 'commander') {
        this.byId.delete(u.id);
        removed = true;
      }
    }
    if (removed) this.units = this.units.filter((u) => keep.has(u.id) || u.role === 'commander');
  }

  // ------------------------------------------------------------------ queries

  unit(id: number): Unit | undefined {
    return this.byId.get(id);
  }

  core(p: Player): Unit {
    return this.byId.get(p.coreId)!;
  }

  tierSpec(p: Player): TierSpec {
    return CONFIG.tiers[p.tier]!;
  }

  weaponsOf(p: Player): WeaponId[] {
    if (p.weaponOverride && this.tick < p.weaponOverrideUntil) {
      const base = this.tierSpec(p).weapons;
      return [p.weaponOverride, ...base.filter((w) => w === 'heavy' || w === 'emp').filter((w) => w !== p.weaponOverride)];
    }
    return this.tierSpec(p).weapons;
  }

  isShielded(p: Player): boolean {
    return this.tick < p.shieldUntil;
  }

  isDashing(p: Player): boolean {
    return this.tick < p.dashUntil;
  }

  isStunned(u: Unit): boolean {
    return this.tick < u.stunUntil;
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

  leader(): Player | null {
    let best: Player | null = null;
    for (const p of this.players) if (!best || this.score(p) > this.score(best)) best = p;
    return best;
  }

  commanderSpeed(p: Player): number {
    const c = this.core(p);
    if (this.isStunned(c)) return 0;
    const hacking = p.hackTarget >= 0 ? CONFIG.commander.hackingSpeedMult : 1;
    const boost = buffActive(this, p, 'speed') ? CONFIG.chaos.effects.speedMult : 1;
    return CONFIG.commander.baseSpeed * this.tierSpec(p).speedMult * hacking * boost;
  }

  connectTimeSec(p: Player): number {
    let lead = 0;
    for (const q of this.players) lead = Math.max(lead, q.followerCount);
    const ratio = lead > 0 ? p.followerCount / lead : 1;
    const min = CONFIG.recruit.underdogTimeFactorMin;
    const size = 1 + Math.min(CONFIG.recruit.sizePenaltyMax, p.followerCount * CONFIG.recruit.sizePenaltyPer);
    return CONFIG.recruit.timeSec * (min + (1 - min) * clamp(ratio, 0, 1)) * size;
  }

  getRanking(): RankEntry[] {
    const sorted = [...this.players].sort(
      (a, b) =>
        this.score(b) - this.score(a) ||
        b.stats.peak - a.stats.peak ||
        b.stats.stolen - a.stats.stolen ||
        b.stats.recruited - a.stats.recruited ||
        a.id - b.id,
    );
    return sorted.map((p, i) => ({
      playerId: p.id,
      name: p.name,
      rank: i + 1,
      robots: this.score(p),
      peak: p.stats.peak,
      stolen: p.stats.stolen,
      recruited: p.stats.recruited,
      isAI: p.isAI,
    }));
  }

  // ------------------------------------------------------------------ input

  /**
   * Validate and store a player's input command. Malformed values are
   * sanitised; speed, energy, cooldowns, range and line of sight are all
   * enforced by the simulation, never trusted from the client.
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
    let ax = isFiniteNumber(o.ax) ? o.ax : 0;
    let ay = isFiniteNumber(o.ay) ? o.ay : 0;
    const a = Math.hypot(ax, ay);
    if (a > 1) {
      ax /= a;
      ay /= a;
    }
    p.input = {
      mx,
      my,
      ax,
      ay,
      fire: o.fire === true,
      hack: o.hack === true,
      shield: o.shield === true,
      dash: o.dash === true,
      mega: o.mega === true,
      assist: o.assist === true,
      autoAim: o.autoAim === true,
    };
    return true;
  }

  /** Decision/execution profile of an AI-driven commander (difficulty, or simulated-human skill). */
  aiProfile(p: Player): AIProfile {
    const skill = this.simSkills[p.id];
    if (skill) return SKILL_PROFILES[skill];
    return DIFFICULTY_PROFILES[this.difficulty];
  }

  /**
   * Early protection on easier levels: during the first seconds an AI seat
   * (commander and robots) does not attack a human seat unless that human hit
   * it first. Human seats are never restricted. Same rule for every human seat.
   */
  graceProtects(attacker: Player, targetOwner: number): boolean {
    if (attacker.humanSeat) return false;
    const q = this.players[targetOwner];
    if (!q || !q.humanSeat) return false;
    if (this.playSec >= DIFFICULTY_PROFILES[this.difficulty].graceSec) return false;
    const provoked = attacker.lastDamagedBy === targetOwner && this.tick - attacker.lastDamageTick < secToTicks(4);
    return !provoked;
  }

  /** Seconds since the match started (0 during the countdown). */
  get playSec(): number {
    return Math.max(0, this.tick - this.countdownTicks) / CONFIG.tickRate;
  }

  /**
   * Robot availability on easier levels: a few neutral robots in front of each
   * human seat, so the first recruitments happen within seconds. Same rule for
   * every human seat; deterministic (seeded).
   */
  private placeStarterNeutrals(): void {
    const n = DIFFICULTY_PROFILES[this.difficulty].starterNeutrals;
    if (n <= 0 || !this.spawningEnabled) return;
    const cx = this.map.width / 2;
    const cy = this.map.height / 2;
    for (const p of this.players) {
      if (!p.humanSeat) continue;
      const c = this.core(p);
      const a = Math.atan2(cy - c.y, cx - c.x);
      for (let i = 0; i < n; i++) {
        const d = 150 + (i % 4) * 45;
        const off = (i - n / 2) * 0.22;
        const spot = this.freeSpotNear(c.x + Math.cos(a + off) * d, c.y + Math.sin(a + off) * d, 40);
        const u = this.createUnit(this.pickClass(), spot.x, spot.y);
        u.gx = u.x;
        u.gy = u.y;
      }
    }
  }

  /** AI bot substitution (e.g. a human disconnects). */
  setAIControl(playerId: number, isAI: boolean): void {
    const p = this.players[playerId];
    if (!p) return;
    p.isAI = isAI;
    p.connected = !isAI;
    p.input = { ...EMPTY_INPUT };
  }

  // ------------------------------------------------------------------ step

  step(): void {
    this.events.length = 0;
    if (this.phase === 'ended') return;
    for (const u of this.units) {
      u.px = u.x;
      u.py = u.y;
    }
    for (const pr of this.projectiles) {
      pr.px = pr.x;
      pr.py = pr.y;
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

    for (const p of this.players) if (p.isAI) p.input = computeAIInput(this, p, this.aiMemory[p.id]!);

    this.handleAbilities();
    this.handleRespawns();
    this.handleEvolution();
    this.moveCommanders();
    for (const p of this.players) {
      layoutFormation(this, p);
      if ((this.tick + p.id) % CONFIG.formation.linkIntervalTicks === 0) updateLinks(this, p);
    }
    this.updateFlowFields();
    this.moveFollowers();
    this.moveNeutrals();
    this.rebuildGrid();
    this.handleRecruitment();
    stepHacking(this);
    stepCombat(this);
    if (this.buildingsEnabled) stepBuildings(this);
    if (this.eventsEnabled) stepEvents(this);
    stepChaos(this);
    this.handleEnergy();
    if (this.spawningEnabled) this.handleSpawning();
    this.cleanupDead();

    for (const p of this.players) {
      p.stats.peak = Math.max(p.stats.peak, this.score(p));
      p.stats.highestTier = Math.max(p.stats.highestTier, p.tier);
      if (p.weaponOverride && this.tick >= p.weaponOverrideUntil) p.weaponOverride = null;
    }

    this.tick++;
    const left = this.timeLeftSec;
    if (!this.finalAssault && left <= CONFIG.match.finalAssaultSec) {
      this.finalAssault = true;
      this.events.push({ t: 'finalAssault' });
    }
    if (!this.overload && left <= CONFIG.match.overloadSec) {
      this.overload = true;
      this.events.push({ t: 'overload' });
    }
    if (left <= CONFIG.match.finalCountdownSec && left > 0 && (this.endTick - this.tick) % CONFIG.tickRate === 0) {
      this.events.push({ t: 'finalCountdown', sec: Math.round(left) });
    }
    if (this.tick >= this.endTick) {
      this.phase = 'ended';
      this.events.push({ t: 'phase', phase: 'ended' });
    }
  }

  // ------------------------------------------------------------------ abilities

  spend(p: Player, amount: number): boolean {
    if (amount < 0 || p.energy < amount) return false;
    p.energy = Math.max(0, p.energy - amount);
    return true;
  }

  private handleAbilities(): void {
    const sh = CONFIG.shield;
    const da = CONFIG.dash;
    for (const p of this.players) {
      const shieldEdge = p.input.shield && !p.prevShield;
      const dashEdge = p.input.dash && !p.prevDash;
      const megaEdge = !!p.input.mega && !p.prevMega;
      p.prevShield = p.input.shield;
      p.prevDash = p.input.dash;
      p.prevMega = !!p.input.mega;
      if (!p.alive) continue;
      const c = this.core(p);
      addMega(this, p, CONFIG.mega.passivePerSec / CONFIG.tickRate);
      if (megaEdge) megaPulse(this, p);
      if (shieldEdge) {
        if (this.tick < p.shieldReadyAt) this.events.push({ t: 'denied', player: p.id, what: 'shield', reason: 'cooldown' });
        else if (!this.spend(p, sh.cost)) this.events.push({ t: 'denied', player: p.id, what: 'shield', reason: 'energy' });
        else {
          const bonus = Math.min(sh.guardianBonusMaxSec, p.classCounts.guardian * sh.guardianBonusSec);
          const over = buffActive(this, p, 'overshield') ? CONFIG.chaos.effects.overshieldDurationMult : 1;
          p.shieldUntil = this.tick + secToTicks((sh.durationSec + bonus) * over);
          p.shieldReadyAt = this.tick + secToTicks(sh.cooldownSec);
          this.events.push({ t: 'shield', player: p.id });
        }
      }
      if (dashEdge && !this.isStunned(c)) {
        if (this.tick < p.dashReadyAt) this.events.push({ t: 'denied', player: p.id, what: 'dash', reason: 'cooldown' });
        else if (!this.spend(p, da.cost)) this.events.push({ t: 'denied', player: p.id, what: 'dash', reason: 'energy' });
        else {
          let dx = p.input.mx;
          let dy = p.input.my;
          if (Math.hypot(dx, dy) < 0.2) {
            dx = Math.cos(c.angle);
            dy = Math.sin(c.angle);
          }
          const m = Math.hypot(dx, dy) || 1;
          p.dashX = dx / m;
          p.dashY = dy / m;
          p.dashUntil = this.tick + secToTicks(da.durationSec);
          p.dashReadyAt = this.tick + secToTicks(da.cooldownSec);
          this.events.push({ t: 'dash', player: p.id });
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
      c.hp = c.maxHp = this.tierSpec(p).hp;
      c.radius = this.tierSpec(p).radius;
      c.stunUntil = 0;
      c.changedTick = this.tick;
      p.alive = true;
      p.shieldUntil = this.tick + secToTicks(CONFIG.commander.spawnShieldSec);
      this.events.push({ t: 'respawn', player: p.id });
    }
  }

  safestSpawn(p: Player): { x: number; y: number } {
    let best = this.map.playerSpawns[0]!;
    let bestScore = -1;
    for (const s of this.map.playerSpawns) {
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

  // ------------------------------------------------------------------ evolution

  /** Tier follows army size: immediate upgrades, delayed downgrades with hysteresis. */
  handleEvolution(): void {
    const tiers = CONFIG.tiers;
    for (const p of this.players) {
      const n = p.followerCount;
      let t = p.tier;
      while (t + 1 < tiers.length && n >= tiers[t + 1]!.min) t++;
      if (t > p.tier) {
        this.setTier(p, t);
        p.tierDownSince = -1;
        continue;
      }
      if (p.tier > 0 && n < tiers[p.tier]!.min - CONFIG.tierHysteresis) {
        if (p.tierDownSince < 0) p.tierDownSince = this.tick;
        else if (this.tick - p.tierDownSince >= secToTicks(CONFIG.tierDownDelaySec)) {
          this.setTier(p, p.tier - 1);
          p.tierDownSince = -1;
        }
      } else p.tierDownSince = -1;
    }
  }

  setTier(p: Player, t: number): void {
    if (t === p.tier) return;
    const up = t > p.tier;
    const c = this.core(p);
    const spec = CONFIG.tiers[t]!;
    const frac = c.maxHp > 0 ? c.hp / c.maxHp : 1;
    p.tier = t;
    c.maxHp = spec.hp;
    c.hp = Math.max(1, Math.min(spec.hp, Math.round(spec.hp * frac + (up ? spec.hp * 0.15 : 0))));
    c.radius = spec.radius;
    c.changedTick = this.tick;
    this.assignEscorts(p);
    this.events.push({ t: 'evolve', player: p.id, tier: t, up });
  }

  /** Arm the first N workers of the army (tier perk). */
  assignEscorts(p: Player): void {
    let left = this.tierSpec(p).armedEscorts;
    for (let i = 0; i < p.followerCount; i++) {
      const u = this.byId.get(p.followers[i]!)!;
      if (u.cls !== 'worker') continue;
      u.armed = left > 0;
      if (left > 0) left--;
    }
  }

  // ------------------------------------------------------------------ movement

  private moveCommanders(): void {
    const k = 1 - Math.exp(-CONFIG.commander.accel * DT);
    for (const p of this.players) {
      if (!p.alive) continue;
      const c = this.core(p);
      const inp = p.input;
      const aimMag = Math.hypot(inp.ax, inp.ay);
      if (aimMag > 0.15) {
        p.aimAngle = Math.atan2(inp.ay, inp.ax);
        p.lastAimTick = this.tick;
        p.autoTargetId = -1;
      } else if (inp.fire && inp.autoAim && !p.isAI) {
        // Mobile FIRE button held without dragging: aim at the best visible enemy in range.
        const t = autoTarget(this, p, c);
        if (t) {
          p.aimAngle = Math.atan2(t.y - c.y, t.x - c.x);
          p.lastAimTick = this.tick;
        }
      }
      if (this.isDashing(p)) {
        c.vx = p.dashX * CONFIG.dash.speed;
        c.vy = p.dashY * CONFIG.dash.speed;
      } else {
        const sp = this.commanderSpeed(p);
        c.vx += (inp.mx * sp - c.vx) * k;
        c.vy += (inp.my * sp - c.vy) * k;
      }
      c.x += c.vx * DT;
      c.y += c.vy * DT;
      this.statics.resolve(c, c.radius);
      const speed = Math.hypot(c.vx, c.vy);
      c.odo += speed * DT;
      if (speed > 25) {
        c.angle = Math.atan2(c.vy, c.vx);
        p.lastMoveAngle = c.angle;
      }
      // Turret follows the aim stick; when idle it drifts back to the body heading.
      if (this.tick - p.lastAimTick > secToTicks(1.2) && this.tick - p.lastFireTick > secToTicks(1.2)) p.aimAngle = c.angle;
      c.aim = p.aimAngle;
    }
  }

  private updateFlowFields(): void {
    // Staggered: one player's flow field per tick (cheap, ~2 ms worst case).
    if (this.tick % 2 !== 0) return;
    const n = this.players.length;
    const p = this.players[(this.tick / 2) % n];
    if (!p || !p.alive) return;
    const c = this.core(p);
    this.nav.flowField(c.x, c.y, this.flow[p.id]);
  }

  private moveFollowers(): void {
    const regroupDist2 = CONFIG.units.regroupDist ** 2;
    const regroupTicks = secToTicks(CONFIG.units.regroupAfterSec);
    for (const p of this.players) {
      if (p.followerCount === 0) continue;
      const c = this.core(p);
      const maxSp = (p.alive ? this.commanderSpeed(p) || CONFIG.commander.baseSpeed : CONFIG.commander.baseSpeed) * CONFIG.units.followerCatchUpMult + CONFIG.units.followerSpeedBonus;
      for (let s = 0; s < p.followerCount; s++) {
        const u = this.byId.get(p.followers[s]!)!;
        if (this.isStunned(u)) {
          u.vx *= 0.8;
          u.vy *= 0.8;
        } else if (!p.alive) {
          // Leaderless army holds position until the commander respawns.
          u.vx *= 0.85;
          u.vy *= 0.85;
        } else {
          let gx = u.tx;
          let gy = u.ty;
          if (!this.statics.walkable(u.x, u.y, gx, gy, u.radius - 2)) {
            const stp = this.nav.flowStep(this.flow[p.id]!, u.x, u.y);
            if (stp) {
              gx = stp.x;
              gy = stp.y;
            }
          }
          let dx = gx - u.x;
          let dy = gy - u.y;
          const d = Math.hypot(dx, dy);
          const spd = Math.min(maxSp * CONFIG.classes[u.cls].speed, d * 6);
          if (d > 0.01) {
            dx /= d;
            dy /= d;
          }
          let vx = dx * spd;
          let vy = dy * spd;
          // Separation from friendly neighbours.
          const sep = u.radius * 2.2;
          this.grid.query(u.x, u.y, sep, (o, d2) => {
            if (o === u || o.owner !== p.id || d2 < 1e-6) return;
            const dd = Math.sqrt(d2);
            const push = ((sep - dd) / sep) * 90;
            vx += ((u.x - o.x) / dd) * push;
            vy += ((u.y - o.y) / dd) * push;
          });
          u.vx = vx;
          u.vy = vy;
        }
        u.x += u.vx * DT;
        u.y += u.vy * DT;
        this.statics.resolve(u, u.radius);
        const sp = Math.hypot(u.vx, u.vy);
        u.odo += sp * DT;
        if (sp > 15) u.angle = Math.atan2(u.vy, u.vx);
        if (u.targetId < 0 && u.healId < 0) u.aim = u.angle;

        // Anti-trap: a follower stranded far away for too long regroups near the commander.
        if (p.alive && dist2(u.x, u.y, c.x, c.y) > regroupDist2) {
          if (++u.farTicks > regroupTicks) {
            const spot = this.freeSpotNear(c.x, c.y, 90);
            u.x = u.px = spot.x;
            u.y = u.py = spot.y;
            u.farTicks = 0;
          }
        } else u.farTicks = 0;
      }
    }
  }

  /** A free position near (x, y), searched on the nav grid. */
  freeSpotNear(x: number, y: number, spread: number): { x: number; y: number } {
    for (let i = 0; i < 12; i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const r = this.rng.range(20, spread);
      const px = x + Math.cos(a) * r;
      const py = y + Math.sin(a) * r;
      if (this.statics.isFree(px, py, 13) && this.statics.walkable(x, y, px, py, 6)) return { x: px, y: py };
    }
    const n = this.nav.nearest(x, y);
    return n >= 0 ? { x: this.nav.nx[n]!, y: this.nav.ny[n]! } : { x, y };
  }

  private moveNeutrals(): void {
    const sp = CONFIG.units.neutralSpeed;
    const k = 1 - Math.exp(-3 * DT);
    for (const u of this.units) {
      if (u.role !== 'neutral' || !u.active) continue;
      if (this.isStunned(u)) {
        u.vx *= 0.9;
        u.vy *= 0.9;
      } else {
        const d = Math.hypot(u.gx - u.x, u.gy - u.y);
        if (d < 18 || u.stuckTicks > 30) this.pickWanderGoal(u);
        const dd = Math.hypot(u.gx - u.x, u.gy - u.y) || 1;
        const s = sp * CONFIG.classes[u.cls].speed;
        u.vx += (((u.gx - u.x) / dd) * s - u.vx) * k;
        u.vy += (((u.gy - u.y) / dd) * s - u.vy) * k;
      }
      const bx = u.x;
      const by = u.y;
      u.x += u.vx * DT;
      u.y += u.vy * DT;
      this.statics.resolve(u, u.radius);
      const moved = Math.hypot(u.x - bx, u.y - by);
      u.stuckTicks = moved < 0.3 && !this.isStunned(u) ? u.stuckTicks + 1 : 0;
      u.odo += moved;
      if (moved > 0.4) u.angle = Math.atan2(u.y - by, u.x - bx);
      u.aim = u.angle;
    }
  }

  private pickWanderGoal(u: Unit): void {
    for (let i = 0; i < 8; i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const r = this.rng.range(80, 260);
      const gx = clamp(u.x + Math.cos(a) * r, 30, this.map.width - 30);
      const gy = clamp(u.y + Math.sin(a) * r, 30, this.map.height - 30);
      if (this.statics.walkable(u.x, u.y, gx, gy, u.radius)) {
        u.gx = gx;
        u.gy = gy;
        u.stuckTicks = 0;
        return;
      }
    }
    u.gx = u.x + this.rng.range(-40, 40);
    u.gy = u.y + this.rng.range(-40, 40);
    u.stuckTicks = 0;
  }

  rebuildGrid(): void {
    this.grid.clear();
    for (const u of this.units) if (u.active) this.grid.insert(u);
  }

  // ------------------------------------------------------------------ army management

  addFollower(p: Player, u: Unit): boolean {
    if (p.followerCount >= CONFIG.neutrals.maxRobots) return false;
    u.role = 'follower';
    u.owner = p.id;
    u.slot = p.followerCount;
    p.followers[p.followerCount] = u.id;
    p.followerCount++;
    p.classCounts[u.cls]++;
    u.connectBy = -1;
    u.connectProgress = 0;
    u.stunUntil = 0;
    u.targetId = -1;
    u.healId = -1;
    u.link = p.coreId;
    u.changedTick = this.tick;
    u.armed = false;
    this.assignEscorts(p);
    return true;
  }

  /** Keep the follower list compact: the last follower fills the hole. */
  removeFollower(p: Player, u: Unit): void {
    const s = u.slot;
    const last = p.followerCount - 1;
    if (s < 0 || s > last || p.followers[s] !== u.id) throw new Error(`removeFollower: unit ${u.id} not in player ${p.id}`);
    if (s !== last) {
      const moved = this.byId.get(p.followers[last]!)!;
      p.followers[s] = moved.id;
      moved.slot = s;
    }
    p.followers.length = last;
    p.followerCount--;
    p.classCounts[u.cls]--;
    u.slot = -1;
    const wasArmed = u.armed;
    u.armed = false;
    for (let i = 0; i < p.followerCount; i++) {
      const f = this.byId.get(p.followers[i]!)!;
      if (f.link === u.id) f.link = p.coreId;
    }
    if (wasArmed) this.assignEscorts(p);
  }

  makeNeutral(u: Unit, stunTicks: number, vx: number, vy: number): void {
    u.role = 'neutral';
    u.owner = NEUTRAL;
    u.slot = -1;
    u.link = -1;
    u.connectBy = -1;
    u.connectProgress = 0;
    u.stunUntil = this.tick + stunTicks;
    u.vx = vx;
    u.vy = vy;
    u.targetId = -1;
    u.healId = -1;
    u.armed = false;
    u.gx = u.x;
    u.gy = u.y;
    u.changedTick = this.tick;
  }

  /** Spawn n new followers for p around (x, y) (rewards, factories). */
  spawnFollowersFor(p: Player, n: number, x: number, y: number, cls?: UnitClass): Unit[] {
    const out: Unit[] = [];
    for (let i = 0; i < n && this.units.length < CONFIG.neutrals.maxRobots; i++) {
      const spot = this.freeSpotNear(x, y, 80);
      const u = this.createUnit(cls ?? this.pickClass(), spot.x, spot.y);
      this.addFollower(p, u);
      out.push(u);
    }
    return out;
  }

  private cleanupDead(): void {
    let dead = false;
    for (const u of this.units) {
      if (u.role === 'dead') {
        dead = true;
        this.byId.delete(u.id);
      }
    }
    if (dead) this.units = this.units.filter((u) => u.role !== 'dead');
  }

  // ------------------------------------------------------------------ recruitment

  private readonly cand = new Map<number, { p: number; d2: number }>();

  private handleRecruitment(): void {
    const cand = this.cand;
    cand.clear();
    const r = CONFIG.recruit.radius;
    for (const p of this.players) {
      if (!p.alive) continue;
      const c = this.core(p);
      this.grid.query(c.x, c.y, r + c.radius, (u, d2) => {
        if (u.role !== 'neutral' || u.cls === 'golden' || this.isStunned(u)) return;
        const cur = cand.get(u.id);
        if (!cur || d2 < cur.d2 || (d2 === cur.d2 && p.id < cur.p)) cand.set(u.id, { p: p.id, d2 });
      });
    }
    for (const u of this.units) {
      if (u.role !== 'neutral') continue;
      const c = cand.get(u.id);
      if (!c) {
        if (u.connectProgress > 0) u.connectProgress = Math.max(0, u.connectProgress - DT * 3);
        if (u.connectProgress === 0) u.connectBy = -1;
        continue;
      }
      const p = this.players[c.p]!;
      if (u.connectBy !== p.id) {
        u.connectBy = p.id;
        u.connectProgress = 0;
      }
      u.connectProgress += DT / this.connectTimeSec(p);
      if (u.connectProgress >= 1 && this.addFollower(p, u)) {
        p.stats.recruited++;
        this.events.push({ t: 'recruit', unit: u.id, player: p.id });
      }
    }
  }

  // ------------------------------------------------------------------ energy & health

  private handleEnergy(): void {
    const e = CONFIG.energy;
    for (const p of this.players) {
      if (!p.alive) continue;
      const c = this.core(p);
      let regen = e.regenPerSec + energyBonus(this, p);
      for (const pad of this.map.pads) {
        if (dist2(c.x, c.y, pad.x, pad.y) <= pad.r * pad.r) {
          regen += e.padRegenPerSec;
          break;
        }
      }
      p.energy = clamp(p.energy + regen * DT, 0, e.max);
      if (this.tick - p.lastDamageTick > secToTicks(CONFIG.commander.regenDelaySec) && c.hp < c.maxHp) {
        c.hp = Math.min(c.maxHp, c.hp + CONFIG.commander.regenPerSec * DT);
      }
    }
  }

  // ------------------------------------------------------------------ spawning

  neutralCount(): number {
    let n = 0;
    for (const u of this.units) if (u.role === 'neutral') n++;
    return n;
  }

  pickClass(): UnitClass {
    const cls = UNIT_CLASSES.filter((c) => CONFIG.classes[c].spawnWeight > 0);
    return this.rng.weighted(cls, cls.map((c) => CONFIG.classes[c].spawnWeight));
  }

  private spawnNeutral(initial: boolean): Unit | null {
    const sp = this.map.spawners;
    let s = sp[0]!;
    if (initial) s = this.rng.pick(sp);
    else {
      const lead = this.leader();
      const lc = lead && lead.alive ? this.core(lead) : null;
      const weights = sp.map((q) => {
        let w = 1;
        if (lc) w += Math.sqrt(dist2(q.x, q.y, lc.x, lc.y)) / 600;
        for (const p of this.players) {
          if (!p.alive) continue;
          const c = this.core(p);
          if (dist2(q.x, q.y, c.x, c.y) < 200 * 200) w *= 0.15;
        }
        return w;
      });
      s = this.rng.weighted(sp, weights);
    }
    const spot = this.freeSpotNear(s.x, s.y, initial ? 160 : 60);
    const u = this.createUnit(this.pickClass(), spot.x, spot.y);
    u.gx = u.x;
    u.gy = u.y;
    if (!initial) u.stunUntil = this.tick + secToTicks(0.4);
    return u;
  }

  private handleSpawning(): void {
    const n = CONFIG.neutrals;
    const target = this.finalAssault ? n.finalTarget : n.target;
    const rate = this.finalAssault ? n.finalSpawnPerSec : n.spawnPerSec;
    const cap = n.maxRobots - n.eventReserve;
    if (this.neutralCount() >= target || this.units.length >= cap) {
      this.spawnAcc = 0;
      return;
    }
    this.spawnAcc += rate * DT;
    while (this.spawnAcc >= 1 && this.units.length < cap) {
      this.spawnAcc -= 1;
      this.spawnNeutral(false);
    }
  }

  // ------------------------------------------------------------------ diagnostics

  /** Deterministic fingerprint of the state (desync detection, tests). */
  hash(): string {
    let h = 0x811c9dc5;
    const mix = (v: number): void => {
      h ^= v | 0;
      h = Math.imul(h, 0x01000193) >>> 0;
    };
    mix(this.tick);
    for (const u of this.units) {
      mix(u.id);
      mix(u.owner + 1);
      mix(Math.round(u.x * 10));
      mix(Math.round(u.y * 10));
      mix(Math.round(u.hp * 10));
    }
    for (const p of this.players) {
      mix(Math.round(p.energy * 100));
      mix(p.followerCount);
      mix(p.tier);
    }
    for (const b of this.buildings) mix(b.owner + 1);
    return h.toString(16);
  }

  /** Violated invariants (empty when the state is valid). */
  checkInvariants(): string[] {
    const errors: string[] = [];
    const seen = new Set<number>();
    if (this.units.length > CONFIG.neutrals.maxRobots + 10) errors.push(`unit cap exceeded: ${this.units.length}`);
    for (const p of this.players) {
      if (!Number.isFinite(p.energy) || p.energy < 0 || p.energy > CONFIG.energy.max) errors.push(`player ${p.id} energy ${p.energy}`);
      if (p.tier < 0 || p.tier >= CONFIG.tiers.length) errors.push(`player ${p.id} tier ${p.tier}`);
      const core = this.byId.get(p.coreId);
      if (!core || core.role !== 'commander' || core.owner !== p.id) errors.push(`player ${p.id} commander invalid`);
      else {
        if (core.active !== p.alive) errors.push(`player ${p.id} commander active/alive mismatch`);
        if (p.alive && (core.hp <= 0 || core.hp > core.maxHp + 1e-6)) errors.push(`player ${p.id} hp ${core.hp}/${core.maxHp}`);
      }
      if (p.followers.length !== p.followerCount) errors.push(`player ${p.id} follower list length`);
      const counts = emptyClassCounts();
      for (let s = 0; s < p.followerCount; s++) {
        const id = p.followers[s]!;
        const u = this.byId.get(id);
        if (!u) {
          errors.push(`player ${p.id} slot ${s} unknown unit ${id}`);
          continue;
        }
        if (seen.has(id)) errors.push(`unit ${id} owned twice`);
        seen.add(id);
        if (u.owner !== p.id || u.role !== 'follower' || u.slot !== s) errors.push(`unit ${id} ownership mismatch`);
        counts[u.cls]++;
      }
      for (const k of UNIT_CLASSES) if (counts[k] !== p.classCounts[k]) errors.push(`player ${p.id} classCounts.${k}`);
    }
    for (const u of this.units) {
      if (u.owner < NEUTRAL || u.owner >= this.players.length) errors.push(`unit ${u.id} bad owner ${u.owner}`);
      if (u.role === 'follower' && !seen.has(u.id)) errors.push(`follower ${u.id} not in any list`);
      if (u.role === 'neutral' && (u.owner !== NEUTRAL || u.slot !== -1)) errors.push(`neutral ${u.id} inconsistent`);
      if (u.role === 'dead') errors.push(`dead unit ${u.id} not cleaned`);
      if (!Number.isFinite(u.x) || !Number.isFinite(u.y)) errors.push(`unit ${u.id} NaN position`);
      if (u.active && u.role !== 'commander' && (u.hp <= 0 || u.hp > u.maxHp + 1e-6)) errors.push(`unit ${u.id} hp ${u.hp}`);
    }
    return errors;
  }
}

export { killCommander };
