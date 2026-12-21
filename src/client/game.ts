/**
 * One match on the client.
 *
 * LOCAL MODE: the World runs in the browser (fixed 30 Hz step) with AI
 * commanders.
 * ONLINE MODE: the World is a mirror filled from server snapshots
 * (interpolated); the client only sends inputs. The local commander is
 * predicted for responsiveness and reconciled against the server using the
 * acknowledged input sequence.
 */
import { CONFIG, DT } from '../shared/config.ts';
import type { GameEvent, PlayerStats, RankEntry } from '../shared/types.ts';
import { World, type PlayerSetup } from '../sim/world.ts';
import type { Sfx } from './audio.ts';
import { InputController } from './input.ts';
import { Fx } from './render/fx.ts';
import type { Renderer } from './render/renderer.ts';
import type { Settings } from './storage.ts';
import { t, type StringKey } from './strings.ts';
import type { Hud } from './ui/hud.ts';
import { applyScenario } from './scenarios.ts';
import type { NetClient } from './net.ts';
import { applySnapshot } from '../net/codec.ts';
import { OnboardingCoach, ONBOARD_STEPS } from './onboarding.ts';
import { RARITY_COLORS } from './render/renderer.ts';
import { saveSettings } from './storage.ts';
import type { Difficulty, PlayerInput } from '../shared/types.ts';
import { BTN, type MatchSetup, type WireSnapshot } from '../net/protocol.ts';

export { AI_ROSTER } from '../shared/roster.ts';
import { AI_ROSTER } from '../shared/roster.ts';
import { quantiseInput, ReplayRecorder, type Replay } from '../sim/replay.ts';

export interface MatchResult {
  ranking: RankEntry[];
  localRank: number;
  finalArmy: number;
  stats: PlayerStats;
  seed: number;
  /** Deterministic input log (local matches; online ones arrive from the server). */
  replay?: Replay;
}

export interface SessionOptions {
  seed: number;
  durationSec?: number;
  demo: boolean;
  autoplay: boolean;
  firstMatch: boolean;
  playerName: string;
  players: number;
  settings: Settings;
  renderer: Renderer;
  touchLayer: HTMLElement;
  sticks: { left: HTMLElement; right: HTMLElement };
  hud: Hud | null;
  sfx: Sfx | null;
  debug: boolean;
  scenario?: string | null;
  /** Solo AI difficulty (ignored online: the server decides). */
  difficulty?: Difficulty;
  /** Unlocked cosmetics (solo): army colour and MEGA PULSE colour. */
  cosmetics?: { army: string; mega: string };
  online?: { client: NetClient; setup: MatchSetup };
  onEnd?: (r: MatchResult) => void;
  onPauseRequest?: () => void;
}

export class GameSession {
  readonly world: World;
  private readonly fx = new Fx();
  private readonly input: InputController | null;
  private raf = 0;
  private last = 0;
  private acc = 0;
  paused = false;
  private running = false;
  private endAt = 0;
  private endFired = false;
  private lastCountdown = -1;
  fps = 60;
  private frameMsAvg = 16;
  simMsAvg = 0;
  private shotsFired = 0;
  private teleportCount = 0;
  private readonly localId: number;
  // ---- online state
  private readonly snapQueue: WireSnapshot[] = [];
  private lastSnapAt = 0;
  private snapIntervalMs = 66;
  private seq = 0;
  private lastSendAt = 0;
  private pred: { x: number; y: number; vx: number; vy: number; ok: boolean } = { x: 0, y: 0, vx: 0, vy: 0, ok: false };
  private hist: { seq: number; x: number; y: number }[] = [];
  private lastInput: PlayerInput = { mx: 0, my: 0, ax: 0, ay: 0, fire: false, hack: false, shield: false, dash: false };
  correctionPx = 0;
  private recorder: ReplayRecorder | null = null;
  private replayLog: Replay | null = null;

  constructor(private readonly o: SessionOptions) {
    if (o.online) {
      const st = o.online.setup;
      this.localId = st.you;
      this.snapIntervalMs = (st.snapshotEvery * 1000) / CONFIG.tickRate;
      this.world = new World({
        seed: st.seed,
        players: st.players.map((p) => ({ name: p.name, isAI: p.isAI, personality: p.personality })),
        durationSec: st.durationSec,
        countdownSec: st.countdownSec,
        initialNeutrals: 0,
        disableSpawning: true,
        disableEvents: true,
      });
      if (st.portals) this.world.portals = st.portals.map((q, i) => ({ id: i, x: q[0]!, y: q[1]!, exit: q[2]!, pair: q[3]! }));
      o.online.client.handlers.snapshot = (snap) => this.snapQueue.push(snap);
    } else {
      this.localId = 0;
      const players: PlayerSetup[] = [{ name: o.demo ? 'ECHO' : o.playerName, isAI: o.demo || o.autoplay, personality: 'opportunist' }];
      for (let i = 1; i < o.players; i++) players.push({ name: AI_ROSTER[(i - 1) % AI_ROSTER.length]!.name, isAI: true, personality: AI_ROSTER[(i - 1) % AI_ROSTER.length]!.personality });
      this.world = new World({ seed: o.seed, players, durationSec: o.durationSec, countdownSec: o.demo ? 0 : undefined, difficulty: o.demo ? 'commander' : (o.difficulty ?? 'commander') });
      if (o.debug && o.scenario) applyScenario(this.world, o.scenario);
      else if (!o.demo) this.recorder = new ReplayRecorder({ seed: o.seed, players: players.map((p) => ({ name: p.name, isAI: p.isAI, personality: p.personality ?? 'opportunist' })), durationSec: o.durationSec ?? CONFIG.match.durationSec, countdownSec: CONFIG.match.countdownSec, difficulty: this.world.difficulty }, players.length);
    }
    this.fx.reduced = o.settings.reducedFx;
    o.renderer.setOptions({ reducedFx: o.settings.reducedFx, colorblind: o.settings.colorblind, localId: this.localId, demo: o.demo, youLabel: t('you'), myColor: o.online ? undefined : o.cosmetics?.army });
    o.renderer.snapCamera(this.world);

    if (!o.demo) {
      const anchor = (): { x: number; y: number } => {
        const c = this.world.core(this.world.players[this.localId]!);
        const [x, y] = o.renderer.worldToScreen(c.x, c.y);
        return { x, y };
      };
      this.input = new InputController(o.touchLayer, o.sticks, anchor, () => o.onPauseRequest?.(), {
        fireThreshold: o.settings.fireThreshold,
        swapSticks: o.settings.swapSticks,
      });
      if (o.hud) {
        const unlock = (): void => o.sfx?.unlock();
        this.input.bindFire(o.hud.fireBtn, unlock);
        this.input.bindButton(o.hud.hackBtn, 'hack', unlock);
        this.input.bindButton(o.hud.shieldBtn, 'shield', unlock);
        this.input.bindButton(o.hud.dashBtn, 'dash', unlock);
        this.input.bindButton(o.hud.megaBtn, 'mega', unlock);
      }
    } else this.input = null;
  }

  start(): void {
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.input?.destroy();
  }

  setPaused(p: boolean): void {
    this.paused = p;
    this.last = performance.now();
  }

  private readonly frame = (now: number): void => {
    if (!this.running) return;
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.frameMsAvg += (dt * 1000 - this.frameMsAvg) * 0.05;
    this.fps = 1000 / Math.max(1, this.frameMsAvg);
    const w = this.world;
    let alphaOnline = -1;
    if (this.o.online) {
      alphaOnline = this.netFrame(now, dt);
      this.fx.update(dt);
    } else if (!this.paused) {
      this.acc += dt;
      let steps = 0;
      const s0 = performance.now();
      while (this.acc >= DT && steps < 4) {
        if (this.input && !w.players[this.localId]!.isAI) {
          const inp = this.input.read();
          this.lastInput = inp;
          w.setInput(this.localId, quantiseInput({ ...inp, assist: this.o.settings.aimAssist }));
        }
        this.recorder?.record(w);
        w.step();
        this.handleEvents(w.events, now);
        this.acc -= DT;
        steps++;
      }
      if (steps) this.simMsAvg += ((performance.now() - s0) / steps - this.simMsAvg) * 0.05;
      if (steps === 4) this.acc = 0;
      this.fx.update(dt);
    }
    if (this.o.demo && w.phase === 'ended') {
      this.running = false;
      this.o.onEnd?.(this.result());
      return;
    }
    const alpha = alphaOnline >= 0 ? alphaOnline : this.paused ? 1 : Math.min(1, this.acc / DT);
    this.o.renderer.render(w, alpha, this.fx, dt, now);
    if (!this.o.demo) this.o.renderer.trackFps(this.fps, now);

    const hud = this.o.hud;
    if (hud) {
      hud.update(w, this.localId, this.o.renderer, now);
      if (w.phase === 'countdown') {
        const c = Math.ceil(w.countdownLeftSec);
        if (c !== this.lastCountdown && c > 0) {
          this.lastCountdown = c;
          hud.centerMsg(`<span class="big">${c}</span>`, now, 900, 'count');
          this.o.sfx?.play('beep');
        }
      }
      this.updateCoach();
      if (this.o.online) {
        const c = this.o.online.client;
        hud.setNet(c.status === 'open' ? `● ${Math.round(c.rtt)} ms` : t('reconnecting'), c.status !== 'open');
      } else hud.setNet(null);
      hud.setFps(this.o.debug ? `${this.fps.toFixed(0)} fps · sim ${this.simMsAvg.toFixed(2)} ms · ${w.units.length} units · q${this.o.renderer.quality}` : null);
    }
    if (w.phase === 'ended' && !this.endFired && !this.o.online) {
      if (this.endAt === 0) {
        this.endAt = now + 1800;
        const res = this.result();
        this.o.sfx?.play(res.localRank === 1 ? 'victory' : 'defeat');
        hud?.centerMsg(`<span class="big ${res.localRank === 1 ? 'go' : ''}">${res.localRank === 1 ? t('rank1') : `#${res.localRank}`}</span>`, now, 1800, 'count');
      }
      if (now >= this.endAt) {
        this.endFired = true;
        this.o.onEnd?.(this.result());
      }
    }
    if (this.o.demo) {
      this.raf = requestAnimationFrame(this.frame);
      return;
    }
    (window as unknown as { __BOT?: unknown }).__BOT = {
      fps: this.fps,
      sim: this.simMsAvg,
      tick: w.tick,
      phase: w.phase,
      units: w.units.length,
      score: w.score(w.players[this.localId]!),
      tier: w.players[this.localId]!.tier,
      hp: w.core(w.players[this.localId]!).hp,
      quality: this.o.renderer.quality,
      projectiles: w.projectiles.filter((p) => p.active).length,
      soundOn: this.o.sfx?.enabled ?? false,
      invariants: this.o.debug ? w.checkInvariants() : undefined,
      dbg: this.o.debug ? this.debugInfo() : undefined,
    };
    this.raf = requestAnimationFrame(this.frame);
  };

  /** Online: apply snapshots, predict the local commander, send inputs. Returns render alpha. */
  private netFrame(now: number, dt: number): number {
    const w = this.world;
    const net = this.o.online!.client;
    const me = w.players[this.localId]!;
    // 1. Inputs at ~30 Hz (button presses are latched by the InputController and the server).
    if (this.input && now - this.lastSendAt >= 1000 / CONFIG.tickRate - 1) {
      this.lastSendAt = now;
      const inp = this.input.read();
      this.lastInput = inp;
      const b = (inp.fire ? BTN.fire : 0) | (inp.hack ? BTN.hack : 0) | (inp.shield ? BTN.shield : 0) | (inp.dash ? BTN.dash : 0) | (this.o.settings.aimAssist ? BTN.assist : 0) | (inp.autoAim ? BTN.autoAim : 0) | (inp.mega ? BTN.mega : 0);
      const r = (v: number): number => Math.round(v * 1000) / 1000;
      net.send({ t: 'i', s: ++this.seq, mx: r(inp.mx), my: r(inp.my), ax: r(inp.ax), ay: r(inp.ay), b });
      if (this.pred.ok) {
        this.hist.push({ seq: this.seq, x: this.pred.x, y: this.pred.y });
        if (this.hist.length > 90) this.hist.shift();
      }
    }
    // 2. Apply received snapshots.
    let applied = false;
    while (this.snapQueue.length) {
      const snap = this.snapQueue.shift()!;
      applySnapshot(w, snap, this.localId);
      this.handleEvents(w.events, now);
      this.reconcile(snap.ack);
      applied = true;
    }
    if (applied) this.lastSnapAt = now;
    // 3. Predict the local commander every frame.
    const c = w.core(me);
    if (me.alive && this.pred.ok) {
      const inp = this.lastInput;
      const spec = w.tierSpec(me);
      let sp = CONFIG.commander.baseSpeed * spec.speedMult * (me.hackTarget >= 0 ? CONFIG.commander.hackingSpeedMult : 1);
      if (w.isStunned(c)) sp = 0;
      const k = 1 - Math.exp(-CONFIG.commander.accel * dt);
      if (w.isDashing(me)) {
        const m = Math.hypot(inp.mx, inp.my) || 1;
        this.pred.vx = (inp.mx / m) * CONFIG.dash.speed;
        this.pred.vy = (inp.my / m) * CONFIG.dash.speed;
      } else {
        this.pred.vx += (inp.mx * sp - this.pred.vx) * k;
        this.pred.vy += (inp.my * sp - this.pred.vy) * k;
      }
      const pos = { x: this.pred.x + this.pred.vx * dt, y: this.pred.y + this.pred.vy * dt };
      w.statics.resolve(pos, c.radius);
      this.pred.x = pos.x;
      this.pred.y = pos.y;
      c.px = c.x = pos.x;
      c.py = c.y = pos.y;
      c.vx = this.pred.vx;
      c.vy = this.pred.vy;
      if (Math.hypot(c.vx, c.vy) > 25) c.angle = Math.atan2(c.vy, c.vx);
      if (Math.hypot(inp.ax, inp.ay) > 0.15) {
        me.aimAngle = Math.atan2(inp.ay, inp.ax);
        me.lastAimTick = w.tick;
      }
      c.aim = me.aimAngle;
    }
    return Math.min(1, (now - this.lastSnapAt) / this.snapIntervalMs);
  }

  /** Compare the server position (at the acknowledged input) with our history; correct smoothly. */
  private reconcile(ack: number): void {
    const w = this.world;
    const me = w.players[this.localId]!;
    const c = w.core(me);
    if (!me.alive) {
      this.pred.ok = false;
      this.hist = [];
      return;
    }
    const sx = c.x;
    const sy = c.y;
    if (!this.pred.ok) {
      this.pred = { x: sx, y: sy, vx: 0, vy: 0, ok: true };
      this.hist = [];
      return;
    }
    let h: { seq: number; x: number; y: number } | undefined;
    while (this.hist.length && this.hist[0]!.seq <= ack) h = this.hist.shift();
    const ex = sx - (h ? h.x : this.pred.x);
    const ey = sy - (h ? h.y : this.pred.y);
    const err = Math.hypot(ex, ey);
    this.correctionPx += (err - this.correctionPx) * 0.1;
    if (err > 160) {
      this.pred.x = sx;
      this.pred.y = sy;
      this.hist = [];
    } else {
      this.pred.x += ex * 0.35;
      this.pred.y += ey * 0.35;
      for (const e of this.hist) {
        e.x += ex * 0.35;
        e.y += ey * 0.35;
      }
    }
  }

  /** Online: the server announced the final ranking. */
  finishOnline(ranking: RankEntry[], stats: PlayerStats[]): void {
    if (this.endFired) return;
    this.endFired = true;
    const me = this.localId;
    const entry = ranking.find((r) => r.playerId === me)!;
    this.o.sfx?.play(entry.rank === 1 ? 'victory' : 'defeat');
    this.o.onEnd?.({ ranking, localRank: entry.rank, finalArmy: entry.robots, stats: stats[me] ?? this.world.players[me]!.stats, seed: this.world.seed });
  }

  get online(): boolean {
    return !!this.o.online;
  }

  get playerId(): number {
    return this.localId;
  }

  /** Debug/e2e helpers (only with ?debug=1). */
  private debugInfo(): unknown {
    const w = this.world;
    const p = w.players[this.localId]!;
    const c = w.core(p);
    let neutral: [number, number] | null = null;
    let enemy: [number, number] | null = null;
    let bd = Infinity;
    let be = Infinity;
    for (const u of w.units) {
      const d = (u.x - c.x) ** 2 + (u.y - c.y) ** 2;
      if (u.role === 'neutral' && u.cls !== 'golden' && d < bd) {
        bd = d;
        neutral = [u.x - c.x, u.y - c.y];
      }
      if (u.role === 'follower' && u.owner !== p.id && d < be) {
        be = d;
        enemy = [u.x - c.x, u.y - c.y];
      }
    }
    const pathTo = (x: number, y: number): [number, number] | null => {
      const path = w.nav.findPath(c.x, c.y, x, y, c.radius);
      const wp = path[0];
      return wp ? [wp.x - c.x, wp.y - c.y] : null;
    };
    const site = w.buildings.find((b) => b.owner !== p.id);
    return {
      toNeutral: neutral,
      toEnemy: enemy,
      enemyDist: Math.sqrt(be),
      neutralPath: neutral ? pathTo(c.x + neutral[0], c.y + neutral[1]) : null,
      buildingPath: site ? pathTo(site.zx, site.zy) : null,
      buildingDist: site ? Math.hypot(site.zx - c.x, site.zy - c.y) : -1,
      stats: p.stats,
      hacking: p.hackTarget >= 0,
      followers: p.followerCount,
      buildingsOwned: w.buildings.filter((b) => b.owner === p.id).length,
      event: w.arenaEvent ? { type: w.arenaEvent.type, phase: w.arenaEvent.phase } : null,
      energy: p.energy,
      online: !!this.o.online,
      rtt: this.o.online?.client.rtt ?? 0,
      correction: this.correctionPx,
      others: w.players.map((q) => ({ id: q.id, name: q.name, ai: q.isAI, alive: q.alive, x: w.core(q).x, y: w.core(q).y, army: q.followerCount })),
      pos: [c.x, c.y],
      aim: p.aimAngle,
      shotsFired: this.shotsFired,
      difficulty: this.world.difficulty,
      inp: { mx: Math.round(this.lastInput.mx * 100) / 100, my: Math.round(this.lastInput.my * 100) / 100, fire: this.lastInput.fire, autoAim: !!this.lastInput.autoAim, hack: this.lastInput.hack },
      autoTarget: p.autoTargetId,
      autoTargetPos: p.autoTargetId >= 0 && w.unit(p.autoTargetId) ? [w.unit(p.autoTargetId)!.x, w.unit(p.autoTargetId)!.y] : null,
      coach: this.coach?.current ?? null,
      portals: w.portals.map((q) => [q.x, q.y, q.exit]),
      portalId: p.portalId,
      portalReadyIn: Math.max(0, p.portalReadyAt - w.tick),
      pickups: w.pickups.map((q) => ({ kind: q.kind, rarity: q.rarity, x: q.x, y: q.y })),
      buffs: p.buffs.map((t) => Math.max(0, t - w.tick)),
      pickupsTaken: p.stats.pickups,
      mega: Math.floor(p.megaCharge),
      megaPulses: p.stats.megaPulses,
      teleports: this.teleportCount,
      neutralsNear: this.world.units.filter((u) => u.role === 'neutral' && (u.x - c.x) ** 2 + (u.y - c.y) ** 2 < 330 * 330).length,
      weapon: p.weaponOverride,
    };
  }

  private coach: OnboardingCoach | null = null;
  private movedFrom: { x: number; y: number } | null = null;
  private movedPx = 0;

  /** Contextual onboarding (solo, until completed or skipped once). */
  private updateCoach(): void {
    const o = this.o;
    if (o.demo || o.online || o.autoplay || !o.hud || o.settings.onboardStep >= ONBOARD_STEPS.length) return;
    const w = this.world;
    if (!this.coach) {
      this.coach = new OnboardingCoach(o.hud.rootEl, o.settings.onboardStep, (step, done) => {
        o.settings.onboardStep = done ? ONBOARD_STEPS.length : step;
        saveSettings(o.settings);
        if (done && step >= ONBOARD_STEPS.length) o.hud?.toast(t('obDone'), performance.now() + 2500);
        if (!done) o.sfx?.play('beep');
      });
    }
    const c = w.core(w.players[this.localId]!);
    if (w.phase === 'playing') {
      if (this.movedFrom) this.movedPx += Math.hypot(c.x - this.movedFrom.x, c.y - this.movedFrom.y);
      this.movedFrom = { x: c.x, y: c.y };
    }
    this.coach.update(w, this.localId, { movedPx: this.movedPx, shots: this.shotsFired });
    this.o.renderer.coachStep = this.coach.current;
  }


  private result(): MatchResult {
    const w = this.world;
    const p = w.players[this.localId]!;
    const ranking = w.getRanking();
    if (this.recorder && w.phase === 'ended' && !this.replayLog) this.replayLog = this.recorder.finish(w);
    return { ranking, localRank: ranking.find((r) => r.playerId === this.localId)!.rank, finalArmy: w.score(p), stats: { ...p.stats }, seed: w.seed, replay: this.replayLog ?? undefined };
  }

  private haptic(ms: number): void {
    if (!this.o.settings.haptics || this.o.demo) return;
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
    if (ua && !ua.hasBeenActive) return;
    try {
      navigator.vibrate?.(ms);
    } catch {
      /* unsupported */
    }
  }

  /** Audible only when on (or near) screen. */
  private near(x: number, y: number): number {
    const r = this.o.renderer;
    const [sx, sy] = r.worldToScreen(x, y);
    const m = 120;
    if (sx < -m || sy < -m || sx > r.w + m || sy > r.h + m) return 0;
    return 1;
  }

  private handleEvents(events: readonly GameEvent[], now: number): void {
    const w = this.world;
    const me = this.o.demo ? -1 : this.localId;
    const fx = this.fx;
    const sfx = this.o.demo ? null : this.o.sfx;
    const hud = this.o.hud;
    const r = this.o.renderer;
    for (const e of events) {
      switch (e.t) {
        case 'recruit': {
          const u = w.unit(e.unit);
          if (u) fx.burst(u.x, u.y, r.color(e.player), 6, 110);
          if (e.player === me && u) {
            sfx?.play('recruit');
            fx.text(u.x, u.y - 14, '+1', r.color(me), 14, 0.6);
          }
          break;
        }
        case 'shot': {
          const vis = this.near(e.x, e.y);
          if (e.player === me && e.unit === w.players[me]!.coreId && !vis) this.shotsFired++;
          if (!vis) break;
          const heavy = e.weapon === 'heavy';
          fx.flash(e.x, e.y, e.angle, e.weapon === 'emp' ? '#7FDBFF' : heavy ? '#FFB23E' : r.color(e.player), heavy ? 1.6 : e.weapon === 'unit' ? 0.6 : 1);
          if (e.player === me && e.unit === w.players[me]!.coreId) this.shotsFired++;
          if (e.player === me) {
            sfx?.play(heavy ? 'shootHeavy' : e.weapon === 'emp' ? 'shootEmp' : 'shoot');
            if (heavy) fx.addShake(2);
          } else if (vis) sfx?.play(heavy ? 'shootHeavy' : 'shoot', 0.35);
          break;
        }
        case 'impact': {
          if (!this.near(e.x, e.y)) break;
          const col = e.weapon === 'emp' ? '#7FDBFF' : e.weapon === 'heavy' ? '#FFB23E' : r.color(e.owner);
          if (e.weapon === 'heavy' || e.weapon === 'emp') {
            fx.burst(e.x, e.y, col, 22, 260, 3, 0.5);
            fx.ring(e.x, e.y, col, 6, e.weapon === 'emp' ? 90 : 60, 0.35, 4);
            if (e.weapon === 'heavy') fx.decal(e.x, e.y, 18);
            sfx?.play('explosion', 0.7);
          } else {
            fx.burst(e.x, e.y, e.unitHit ? '#FFFFFF' : col, e.unitHit ? 6 : 4, 140, 2, 0.25);
            if (e.unitHit) fx.burst(e.x, e.y, col, 3, 90, 1.6, 0.2);
            if (e.unitHit && e.owner === me) sfx?.play('hit', 0.8);
          }
          break;
        }
        case 'blocked':
          fx.burst(e.x, e.y, '#FFFFFF', 3, 80, 2, 0.2);
          break;
        case 'destroyed': {
          fx.burst(e.x, e.y, '#FFB23E', 16, 220, 3, 0.55);
          fx.burst(e.x, e.y, r.color(e.owner), 10, 170, 2.4, 0.45);
          fx.burst(e.x, e.y, '#FFFFFF', 5, 90, 3.4, 0.18);
          fx.debris(e.x, e.y, '#4A5268', 9);
          fx.ring(e.x, e.y, r.color(e.owner), 4, 42, 0.32, 3);
          if (e.by === me && e.owner !== me) fx.addShake(1.5);
          fx.decal(e.x, e.y, 12);
          if (this.near(e.x, e.y)) sfx?.play('destroyed', e.owner === me || e.by === me ? 1 : 0.4);
          if (e.owner === me) this.haptic(15);
          break;
        }
        case 'commanderDown':
          fx.burst(e.x, e.y, r.color(e.victim), 50, 360, 4, 0.9);
          fx.debris(e.x, e.y, '#59627A', 16);
          fx.ring(e.x, e.y, '#FF3D5A', 10, 200, 0.7, 7);
          fx.decal(e.x, e.y, 30);
          if (e.victim === me) {
            sfx?.play('down');
            fx.addShake(14);
            this.haptic(150);
            hud?.centerMsg(`<span class="crash">${t('commanderDown')}</span><span class="sub">${t('rebooting')} ${CONFIG.commander.respawnSec}s · −${e.lost} ${t('robots')}</span>`, now, CONFIG.commander.respawnSec * 1000, 'crashed');
          } else if (e.by === me) {
            sfx?.play('kill');
            fx.addShake(6);
          }
          hud?.feedLine(`<i style="color:${r.color(e.by)}">${e.by >= 0 ? this.nameOf(e.by) : '—'}</i> ✖ <i style="color:${r.color(e.victim)}">${this.nameOf(e.victim)}</i>`);
          break;
        case 'hackStart':
          if (e.player === me) sfx?.play('hackStart');
          break;
        case 'hackFail':
          if (e.player === me) {
            sfx?.play('hackFail');
            hud?.toast(t('hackFailed'), now);
          }
          break;
        case 'hackSuccess': {
          fx.burst(e.x, e.y, r.color(e.player), 22, 240, 2.6, 0.5);
          fx.ring(e.x, e.y, r.color(e.player), 6, 70 + e.chain * 25, 0.45, 4);
          fx.ring(e.x, e.y, '#FFFFFF', 4, 40, 0.3, 2);
          if (e.player === me) {
            sfx?.play('hackSuccess');
            fx.text(e.x, e.y - 24, e.chain > 0 ? `${t('hacked')} ×${e.chain + 1}` : t('hacked'), r.color(me), e.chain > 0 ? 22 : 18, 1.1);
            fx.addShake(e.chain > 0 ? 4 : 2);
            this.haptic(25);
          } else if (e.from === me) {
            sfx?.play('stolenFrom');
            fx.text(e.x, e.y - 24, `-${e.chain + 1}`, '#FF5A6E', 18, 0.9);
            this.haptic(40);
          }
          break;
        }
        case 'drop': {
          const u = w.unit(e.unit);
          if (u) fx.burst(u.x, u.y, '#B9C6DA', 4, 90);
          break;
        }
        case 'shield': {
          const c = w.core(w.players[e.player]!);
          fx.ring(c.x, c.y, '#FFFFFF', 20, 140, 0.45, 4);
          if (e.player === me) sfx?.play('shield');
          break;
        }
        case 'dash': {
          const c = w.core(w.players[e.player]!);
          fx.burst(c.x, c.y, r.color(e.player), 10, 160, 2.5, 0.35);
          if (e.player === me) sfx?.play('dash');
          break;
        }
        case 'denied':
          if (e.player === me) {
            sfx?.play('denied');
            hud?.toast(e.reason === 'energy' ? t('lowEnergy') : e.reason === 'target' ? t('noTarget') : e.reason === 'charge' ? t('megaCharging') : t('cooldown'), now);
          }
          break;
        case 'defense': {
          const c = w.core(w.players[e.player]!);
          fx.text(c.x, c.y - 40, '⬡', '#FFFFFF', 20, 0.8);
          break;
        }
        case 'evolve': {
          const p = w.players[e.player]!;
          const c = w.core(p);
          fx.ring(c.x, c.y, r.color(p.id), 10, 160, 0.7, 6);
          fx.burst(c.x, c.y, r.color(p.id), 30, 260, 3, 0.7);
          if (e.player === me) {
            sfx?.play(e.up ? 'evolve' : 'regress');
            if (e.up) {
              hud?.centerMsg(`<span class="evo">${t('evolved')}</span><span class="tiername">${CONFIG.tiers[e.tier]!.name}</span>`, now, 1600, 'evolve');
              fx.addShake(4);
              this.haptic(40);
            } else hud?.toast(`${t('regressed')} : ${CONFIG.tiers[e.tier]!.name}`, now);
          }
          break;
        }
        case 'capture': {
          const b = w.buildings[e.building]!;
          fx.ring(b.zx, b.zy, r.color(e.player), 20, 180, 0.8, 6);
          if (e.player === me) sfx?.play('capture');
          hud?.feedLine(`<i style="color:${r.color(e.player)}">${this.nameOf(e.player)}</i> ⚑ ${t(('fac_' + b.type) as StringKey)}`);
          break;
        }
        case 'produce': {
          const b = w.buildings[e.building]!;
          fx.burst(b.zx, b.zy, r.color(e.player), 10, 120);
          break;
        }
        case 'eventAnnounce':
          sfx?.play('event');
          break;
        case 'eventStart':
          fx.ring(e.x, e.y, '#FFD23E', 10, 160, 0.7, 5);
          break;
        case 'eventWon':
          hud?.feedLine(`★ <i style="color:${r.color(e.player)}">${this.nameOf(e.player)}</i>`);
          if (e.player === me) sfx?.play('capture');
          break;
        case 'pickupSpawn':
          if (e.kind === 'crate' && e.rarity >= 2) hud?.feedLine(`<i style="color:${RARITY_COLORS[e.rarity]}">${t(`rar_${e.rarity}` as StringKey)}</i> ${t('crateAppeared')}`);
          break;
        case 'pickup': {
          const col = e.kind === 'crate' ? RARITY_COLORS[e.rarity]! : e.kind === 'capsule' ? '#8CFF5A' : '#7FDBFF';
          fx.burst(e.x, e.y, col, 18, 220, 2.4, 0.45);
          fx.ring(e.x, e.y, col, 6, 60, 0.4, 3);
          const label = t(`rw_${e.reward}` as StringKey);
          if (e.player === me) {
            sfx?.play('pickup');
            fx.text(e.x, e.y - 26, label, col, 18, 1.2);
            hud?.toast(e.kind === 'crate' ? `${t(`rar_${e.rarity}` as StringKey)} · ${label}` : label, now);
            this.haptic(20);
          } else if (e.kind === 'crate' && e.rarity >= 2) hud?.feedLine(`<i style="color:${r.color(e.player)}">${this.nameOf(e.player)}</i> → <i style="color:${col}">${label}</i>`);
          break;
        }
        case 'teleport':
          fx.ring(e.x, e.y, '#B47CFF', 8, 80, 0.45, 4);
          fx.ring(e.tx, e.ty, '#3DF5C9', 90, 8, 0.45, 5);
          fx.burst(e.tx, e.ty, '#FFFFFF', 20, 200, 2.2, 0.4);
          if (e.player === me) {
            this.teleportCount++;
            sfx?.play('dash');
            r.snapCamera(w);
            hud?.toast(t('teleported'), now);
          }
          break;
        case 'emp':
          fx.ring(e.x, e.y, '#7FDBFF', 10, e.r, 0.55, 6);
          fx.ring(e.x, e.y, '#FFFFFF', 6, e.r * 0.7, 0.4, 2);
          if (!fx.reduced) for (let k = 0; k < 10; k++) fx.flash(e.x, e.y, (k / 10) * Math.PI * 2, '#7FDBFF', 2.2);
          if (e.player === me) {
            sfx?.play('shootEmp');
            if (e.n > 0) hud?.toast(`${t('empHit')} ×${e.n}`, now);
          }
          break;
        case 'megaPulse': {
          const col = r.color(e.player);
          const mc = e.player === me && this.o.cosmetics ? this.o.cosmetics.mega : '#FFC93C';
          fx.ring(e.x, e.y, mc, 14, e.r, 0.6, 8);
          fx.ring(e.x, e.y, col, 8, e.r * 0.8, 0.45, 4);
          fx.ring(e.x, e.y, '#FFFFFF', 4, e.r * 0.45, 0.3, 3);
          if (!fx.reduced) for (let k = 0; k < 18; k++) fx.flash(e.x, e.y, (k / 18) * Math.PI * 2, mc, 3);
          fx.burst(e.x, e.y, mc, 40, 420, 3.2, 0.6);
          fx.addShake(e.player === me ? 12 : 5);
          if (e.player === me) {
            sfx?.play('mega');
            if (e.n > 0) hud?.toast(`${t('megaHit')} ×${e.n}`, now);
            this.haptic(60);
          }
          break;
        }
        case 'megaReady':
          if (e.player === me) {
            sfx?.play('megaReady');
            hud?.toast(t('megaReady'), now);
          }
          break;
        case 'weaponPickup':
          if (e.player === me) {
            sfx?.play('pickup');
            hud?.toast(`${t('weaponGot')} : ${e.weapon.toUpperCase()}`, now);
          }
          break;
        case 'finalAssault':
          sfx?.play('event');
          hud?.centerMsg(`<span class="crash">${t('finalAssault')}</span>`, now, 2200, 'final');
          break;
        case 'finalCountdown':
          sfx?.play('tick');
          break;
        case 'overload':
          sfx?.play('event');
          hud?.centerMsg(`<span class="crash">${t('overload')}</span>`, now, 1800, 'final');
          fx.addShake(4);
          break;
        case 'phase':
          if (e.phase === 'playing') {
            sfx?.play('go');
            hud?.centerMsg(`<span class="big go">${t('go')}</span>`, now, 700, 'count');
          }
          break;
        default:
          break;
      }
    }
  }

  private nameOf(id: number): string {
    if (id === this.localId && !this.o.demo) return t('you');
    return this.world.players[id]?.name ?? '?';
  }
}
