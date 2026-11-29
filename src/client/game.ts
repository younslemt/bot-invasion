/**
 * One match on the client: fixed-step simulation + interpolated rendering.
 *
 * LOCAL MODE: the authoritative World runs in the browser with AI opponents.
 * In Sprint 3 the World moves to the server room and this class will send
 * inputs / receive snapshots instead of calling world.step() directly.
 */
import { CONFIG, DT } from '../shared/config.ts';
import type { GameEvent, PlayerStats, RankEntry } from '../shared/types.ts';
import { World, type PlayerSetup } from '../sim/world.ts';
import { AI_PERSONALITIES } from '../ai/bot-ai.ts';
import type { Sfx } from './audio.ts';
import { InputController } from './input.ts';
import { Fx } from './render/fx.ts';
import type { Renderer } from './render/renderer.ts';
import type { Settings } from './storage.ts';
import { t } from './strings.ts';
import type { Hud } from './ui/hud.ts';

export const AI_NAMES = ['NEON-7', 'ZAPPY', 'KILOBYTE', 'RUSTY', 'GLITCH', 'VOLTA', 'PIXEL', 'BOLT'];

export interface MatchResult {
  ranking: RankEntry[];
  localRank: number;
  finalNetwork: number;
  stats: PlayerStats;
  seed: number;
}

export interface SessionOptions {
  seed: number;
  durationSec?: number;
  demo: boolean;
  autoplay: boolean;
  firstMatch: boolean;
  playerName: string;
  settings: Settings;
  renderer: Renderer;
  canvas: HTMLCanvasElement;
  touchLayer: HTMLElement;
  stick: { base: HTMLElement; knob: HTMLElement };
  hud: Hud | null;
  sfx: Sfx | null;
  debug: boolean;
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
  private startedAt = 0;
  fps = 0;
  frameMsAvg = 16;
  private readonly localId = 0;

  constructor(private readonly o: SessionOptions) {
    const n = CONFIG.match.playerCount;
    const players: PlayerSetup[] = [{ name: o.demo ? AI_NAMES[7]! : o.playerName, isAI: o.demo || o.autoplay, personality: AI_PERSONALITIES[3] }];
    for (let i = 1; i < n; i++) players.push({ name: AI_NAMES[i - 1]!, isAI: true, personality: AI_PERSONALITIES[(i - 1) % 3]! });
    this.world = new World({ seed: o.seed, players, durationSec: o.durationSec, countdownSec: o.demo ? 0.05 : undefined });
    this.fx.reduced = o.settings.reducedFx;
    o.renderer.setOptions({
      reducedFx: o.settings.reducedFx,
      colorblind: o.settings.colorblind,
      localId: this.localId,
      demo: o.demo,
      youLabel: t('you'),
    });
    o.renderer.snapCamera(this.world);

    if (!o.demo) {
      const anchor = (): { x: number; y: number } => {
        const c = this.world.core(this.world.players[this.localId]!);
        const [x, y] = o.renderer.worldToScreen(c.x, c.y);
        return { x, y };
      };
      this.input = new InputController(o.touchLayer, o.stick, anchor, () => o.onPauseRequest?.());
      if (o.hud) {
        this.input.bindButton(o.hud.shieldBtn, 'shield', () => o.sfx?.unlock());
        this.input.bindButton(o.hud.boostBtn, 'boost', () => o.sfx?.unlock());
      }
    } else this.input = null;
  }

  start(): void {
    this.running = true;
    this.last = performance.now();
    this.startedAt = this.last;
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
    if (!this.paused) {
      this.acc += dt;
      let steps = 0;
      while (this.acc >= DT && steps < 5) {
        if (this.input && !w.players[this.localId]!.isAI) w.setInput(this.localId, this.input.read());
        w.step();
        this.handleEvents(w.events, now);
        this.acc -= DT;
        steps++;
      }
      if (steps === 5) this.acc = 0;
      this.fx.update(dt);
    }

    // Demo mode loops forever with a fresh seed.
    if (this.o.demo && w.phase === 'ended') {
      this.running = false;
      this.o.onEnd?.(this.result());
      return;
    }

    const alpha = this.paused ? 1 : Math.min(1, this.acc / DT);
    this.o.renderer.render(w, alpha, this.fx, dt, now);

    if (this.o.hud) {
      this.o.hud.update(w, this.localId, this.o.renderer, now);
      if (w.phase === 'countdown') {
        const c = Math.ceil(w.countdownLeftSec);
        if (c !== this.lastCountdown && c > 0) {
          this.lastCountdown = c;
          this.o.hud.centerMsg(`<span class="big">${c}</span>`, now, 900, 'count');
          this.o.sfx?.play('beep');
        }
      }
      this.updateHints(now);
      this.o.hud.setFps(this.o.debug ? `${this.fps.toFixed(0)} fps · ${w.robots.length} robots` : null);
    }

    if (w.phase === 'ended' && !this.endFired) {
      if (this.endAt === 0) this.endAt = now + 1600;
      if (now >= this.endAt) {
        this.endFired = true;
        this.o.onEnd?.(this.result());
      }
    }

    (window as unknown as { __BOT?: unknown }).__BOT = {
      fps: this.fps,
      tick: w.tick,
      phase: w.phase,
      robots: w.robots.length,
      score: w.score(w.players[this.localId]!),
      invariants: this.o.debug ? w.checkInvariants() : undefined,
      toNeutral: this.o.debug ? this.debugNearestNeutral() : undefined,
    };
    this.raf = requestAnimationFrame(this.frame);
  };

  /** Debug/e2e helper: vector from the local core to the nearest neutral robot. */
  private debugNearestNeutral(): [number, number] | null {
    const w = this.world;
    const c = w.core(w.players[this.localId]!);
    let best: [number, number] | null = null;
    let bd = Infinity;
    for (const r of w.robots) {
      if (r.role !== 'neutral') continue;
      const d = (r.x - c.x) ** 2 + (r.y - c.y) ** 2;
      if (d < bd) {
        bd = d;
        best = [r.x - c.x, r.y - c.y];
      }
    }
    return best;
  }

  private updateHints(now: number): void {
    const hud = this.o.hud;
    if (!hud) return;
    if (!this.o.firstMatch || this.world.phase !== 'playing') {
      hud.hintMsg(null);
      return;
    }
    const s = this.world.playTick / CONFIG.tickRate;
    const hint = s < 5 ? t('hintMove') : s < 11 ? t('hintConnect') : s > 20 && s < 27 ? t('hintInfect') : s > 34 && s < 40 ? t('hintShield') : null;
    hud.hintMsg(hint);
    void now;
  }

  private result(): MatchResult {
    const w = this.world;
    const p = w.players[this.localId]!;
    const ranking = w.getRanking();
    return {
      ranking,
      localRank: ranking.find((r) => r.playerId === this.localId)!.rank,
      finalNetwork: w.score(p),
      stats: { ...p.stats },
      seed: w.seed,
    };
  }

  private haptic(ms: number): void {
    if (!this.o.settings.haptics || this.o.demo) return;
    try {
      navigator.vibrate?.(ms);
    } catch {
      /* unsupported */
    }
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
        case 'connect': {
          const rb = w.robot(e.robot)!;
          fx.burst(rb.x, rb.y, r.color(e.player), 7, 120);
          if (e.player === me) {
            sfx?.play('connect');
            fx.text(rb.x, rb.y - 14, '+1', r.color(me), 15, 0.6);
          }
          break;
        }
        case 'convert': {
          const rb = w.robot(e.robot)!;
          fx.burst(rb.x, rb.y, r.color(e.to), 12, 180, 2.6);
          fx.ring(rb.x, rb.y, r.color(e.to), 8, 34, 0.35, 3);
          if (e.to === me) {
            sfx?.play('convert');
            fx.text(rb.x, rb.y - 16, '+1', r.color(me), 18, 0.7);
          } else if (e.from === me) {
            sfx?.play('lost');
            fx.text(rb.x, rb.y - 16, '-1', '#FF5A6E', 18, 0.7);
            this.haptic(20);
          }
          break;
        }
        case 'chain':
          fx.ring(e.x, e.y, r.color(e.player), 10, 90, 0.5, 5);
          fx.text(e.x, e.y - 30, `${t('chain')} ×${e.count}`, r.color(e.player), 22, 1.1);
          if (e.player === me) {
            sfx?.play('chain');
            fx.addShake(3);
            this.haptic(30);
          }
          break;
        case 'drop': {
          const rb = w.robot(e.robot)!;
          fx.burst(rb.x, rb.y, '#B9C6DA', 4, 90);
          break;
        }
        case 'shield': {
          const c = w.core(w.players[e.player]!);
          fx.ring(c.x, c.y, '#FFFFFF', 20, 120, 0.4, 4);
          if (e.player === me) sfx?.play('shield');
          break;
        }
        case 'overclock': {
          const c = w.core(w.players[e.player]!);
          fx.ring(c.x, c.y, r.color(e.player), 20, 70, 0.3, 3);
          if (e.player === me) sfx?.play('overclock');
          break;
        }
        case 'denied':
          if (e.player === me) {
            sfx?.play('denied');
            hud?.toast(e.reason === 'energy' ? t('lowEnergy') : t('cooldown'), now);
          }
          break;
        case 'lowEnergy':
          if (e.player === me) hud?.toast(t('lowEnergy'), now);
          break;
        case 'defense': {
          const c = w.core(w.players[e.player]!);
          fx.text(c.x, c.y - 40, t('defended'), '#FFFFFF', 18, 0.9);
          if (e.player === me) sfx?.play('defense');
          break;
        }
        case 'crash':
          fx.burst(e.x, e.y, r.color(e.victim), 40, 320, 3.4, 0.8);
          fx.ring(e.x, e.y, '#FF3D5A', 10, 180, 0.7, 6);
          if (e.victim === me) {
            sfx?.play('crash');
            fx.addShake(12);
            this.haptic(120);
            hud?.centerMsg(
              `<span class="crash">${t('crashed')}</span><span class="sub">${t('rebooting')} ${CONFIG.crash.respawnSec}s</span>`,
              now,
              CONFIG.crash.respawnSec * 1000,
              'crashed',
            );
          } else if (e.by === me) {
            sfx?.play('crashDealt');
            fx.addShake(5);
            fx.text(e.x, e.y - 30, `+${e.lost}`, r.color(me), 24, 1.2);
          }
          break;
        case 'respawn': {
          const c = w.core(w.players[e.player]!);
          fx.ring(c.x, c.y, r.color(e.player), 10, 90, 0.6, 4);
          break;
        }
        case 'arenaWarn':
          sfx?.play('warn');
          hud?.bannerMsg(`⚠ ${e.type === 'migration' ? t('evMigrationWarn') : e.type === 'surge' ? t('evSurgeWarn') : t('evRareWarn')}`, 'warn', now, CONFIG.events.warningSec * 1000);
          break;
        case 'arenaStart':
          fx.ring(e.x, e.y, '#FFB23E', 10, 140, 0.6, 5);
          hud?.bannerMsg(e.type === 'migration' ? t('evMigration') : e.type === 'surge' ? t('evSurge') : t('evRare'), 'event', now, 3000);
          break;
        case 'frenzy':
          sfx?.play('warn');
          hud?.bannerMsg(`🔥 ${t('frenzy')}`, 'frenzy', now, 3500);
          break;
        case 'phase':
          if (e.phase === 'playing') {
            sfx?.play('go');
            hud?.centerMsg(`<span class="big go">${t('go')}</span>`, now, 700, 'count');
          } else if (e.phase === 'ended') sfx?.play('end');
          break;
        case 'arenaEnd':
          break;
      }
    }
    void this.startedAt;
  }
}
